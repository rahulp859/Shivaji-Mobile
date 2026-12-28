import { DocumentProofType, FrpAttachmentItem, FrpRecord } from '../types';
import { sanitizeSpreadsheetCell } from '../utils/security';

export const FRP_APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbzT6tHhHcMI8Vh9iOH-RmlJcUcWczz-3Lssdi1cq8IlHNYoj4prT1OB3NLZeI9ms4-Dxw/exec';

export const FRP_APPS_SCRIPT_TOKEN = 'SHIVAJI_FRP_2026_SECURE';
export const FRP_SHEET_URL_STORAGE_KEY = 'shivaji_frp_google_sheet_url';
export const FRP_SHEET_FALLBACK_DRIVE_URL =
  'https://drive.google.com/drive/search?q=Shivaji_Mobile_FRP_Register';

const QUEUE_DB_NAME = 'shivaji_frp_drive_queue_db';
const QUEUE_DB_VERSION = 1;
const QUEUE_STORE_NAME = 'pending_uploads';
const FALLBACK_LS_QUEUE_KEY = 'shivaji_frp_drive_queue_fallback_v1';

export interface FrpAttachmentPayload {
  fileName: string;
  mimeType: string;
  base64Data: string;
  docType: DocumentProofType | string;
}

export interface FrpAppsScriptPayload {
  token: string;
  action: 'save_frp_entry';
  jobId: string;
  dateTime: string;
  bringerType: string;
  customerName: string;
  mobileNumber: string;
  phoneModel: string;
  imei: string;
  imei2: string;
  workType: string;
  idProofType: string;
  documentProofType: string;
  amount: number;
  paymentStatus: string;
  enteredBy: string;
  fileName: string;
  slipBase64: string;
  docBase64: string;
  attachments: FrpAttachmentPayload[];
}

export interface FrpDualImagePayloadInput {
  slipBase64?: string;
  docBase64?: string;
  attachments?: FrpAttachmentPayload[];
}

export interface PendingFrpDriveJob {
  recordId: string;
  payload: FrpAppsScriptPayload;
  queuedAt: string;
  retryCount: number;
  lastError?: string;
}

export interface FrpDriveSyncOutcome {
  status: 'synced' | 'pending' | 'failed';
  mode?: 'cors' | 'no-cors';
  fileUrl?: string;
  slipDriveUrl?: string;
  docDriveUrl?: string;
  docDriveUrls?: string[];
  sheetUrl?: string;
  fileName: string;
  error?: string;
}

export interface FrpDriveTestResult {
  ok: boolean;
  mode: 'cors' | 'no-cors' | 'error';
  fileUrl?: string;
  slipDriveUrl?: string;
  docDriveUrl?: string;
  sheetUrl?: string;
  message: string;
  error?: string;
  latencyMs: number;
}

// ---------------------------------------------------------------------------
// IMAGE COMPRESSION & URL HELPERS
// ---------------------------------------------------------------------------

export function isBase64ImageUrl(url?: string | null): boolean {
  return typeof url === 'string' && /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(url.trim());
}

export function isBase64PdfUrl(url?: string | null): boolean {
  return typeof url === 'string' && /^data:application\/pdf;base64,/i.test(url.trim());
}

export function isBase64DocumentOrImageUrl(url?: string | null): boolean {
  return isBase64ImageUrl(url) || isBase64PdfUrl(url);
}

export function isRemoteHttpUrl(url?: string | null): boolean {
  return typeof url === 'string' && /^https?:\/\//i.test(url.trim());
}

export function getDataUrlByteSize(dataUrl?: string | null): number {
  if (!dataUrl) return 0;
  const parts = dataUrl.split(',');
  const base64Part = parts[1] || '';
  return Math.max(0, Math.ceil((base64Part.length * 3) / 4));
}

export const FRP_MAX_ATTACHMENT_FILES = 2;
export const FRP_MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5MB per file
export const FRP_TARGET_IMAGE_BYTES = 300 * 1024; // ~300KB compressed JPEG

/**
 * Compresses an HTMLImageElement or HTMLVideoElement to crisp JPEG (maxWidth: 1024px, quality: 0.75)
 * for Google Drive archival without bloating Firestore.
 */
export function compressFrpDocumentToJpeg(
  source: HTMLImageElement | HTMLVideoElement,
  naturalW: number,
  naturalH: number,
  maxWidth: number = 1024,
  quality: number = 0.75
): string {
  const safeW = Math.max(1, naturalW || 800);
  const safeH = Math.max(1, naturalH || 600);
  let targetW = safeW;
  let targetH = safeH;

  if (targetW > maxWidth) {
    const scale = maxWidth / targetW;
    targetW = Math.max(1, Math.round(targetW * scale));
    targetH = Math.max(1, Math.round(targetH * scale));
  }
  const maxHeight = Math.round(maxWidth * 1.4);
  if (targetH > maxHeight) {
    const scale = maxHeight / targetH;
    targetW = Math.max(1, Math.round(targetW * scale));
    targetH = Math.max(1, Math.round(targetH * scale));
  }

  const canvas = document.createElement('canvas');
  try {
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(source, 0, 0, targetW, targetH);
    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Compresses an uploaded JPG/PNG document photo down to ~300KB max while preserving legible text/details.
 */
export function compressFrpImageFileToBudgetJpeg(
  file: File,
  maxTargetBytes: number = FRP_TARGET_IMAGE_BYTES
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const widthCandidates = [1200, 1024, 840, 680];
          const qualityCandidates = [0.82, 0.7, 0.58, 0.46, 0.35];
          let bestDataUrl = compressFrpDocumentToJpeg(
            img,
            img.naturalWidth || img.width,
            img.naturalHeight || img.height,
            1200,
            0.82
          );
          if (getDataUrlByteSize(bestDataUrl) <= maxTargetBytes) {
            resolve(bestDataUrl);
            return;
          }

          for (const width of widthCandidates) {
            for (const q of qualityCandidates) {
              const candidate = compressFrpDocumentToJpeg(
                img,
                img.naturalWidth || img.width,
                img.naturalHeight || img.height,
                width,
                q
              );
              bestDataUrl = candidate;
              if (getDataUrlByteSize(candidate) <= maxTargetBytes) {
                resolve(candidate);
                return;
              }
            }
          }
          resolve(bestDataUrl);
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () => reject(new Error('Invalid or corrupted image file'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}

/**
 * Validates and prepares an uploaded JPG, PNG, or PDF ownership proof file (max 5MB per file).
 * Images are compressed to ~300KB JPEG; PDFs are encoded as base64 data URLs.
 */
export async function readFrpAttachmentFile(
  file: File,
  docType: DocumentProofType
): Promise<FrpAttachmentItem> {
  const lowerName = (file.name || '').toLowerCase();
  const mime = (file.type || '').toLowerCase();
  const isPdf = mime === 'application/pdf' || lowerName.endsWith('.pdf');
  const isJpgOrPng =
    mime === 'image/jpeg' ||
    mime === 'image/jpg' ||
    mime === 'image/png' ||
    /\.(jpe?g|png)$/i.test(lowerName);

  if (!isPdf && !isJpgOrPng) {
    throw new Error(`"${file.name}" is not supported. Only JPG, PNG, or PDF files are allowed.`);
  }

  if (file.size > FRP_MAX_ATTACHMENT_BYTES) {
    throw new Error(`"${file.name}" exceeds the 5MB limit. Please choose a smaller file.`);
  }

  const attachmentId = `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  if (isPdf) {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error(`Failed to read "${file.name}".`));
      reader.readAsDataURL(file);
    });
    if (!isBase64PdfUrl(dataUrl)) {
      throw new Error(`"${file.name}" could not be read as a valid PDF.`);
    }
    return {
      id: attachmentId,
      fileName: file.name || `document_${Date.now()}.pdf`,
      mimeType: 'application/pdf',
      sizeBytes: getDataUrlByteSize(dataUrl) || file.size,
      dataUrl,
      docType
    };
  }

  const compressedDataUrl = await compressFrpImageFileToBudgetJpeg(file, FRP_TARGET_IMAGE_BYTES);
  const baseName = (file.name || 'document').replace(/\.[^.]+$/, '');
  return {
    id: attachmentId,
    fileName: `${baseName}.jpg`,
    mimeType: 'image/jpeg',
    sizeBytes: getDataUrlByteSize(compressedDataUrl),
    dataUrl: compressedDataUrl,
    docType
  };
}

export function compressFrpFileToJpeg(
  file: File,
  maxWidth: number = 1024,
  quality: number = 0.75
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const dataUrl = compressFrpDocumentToJpeg(
            img,
            img.naturalWidth || img.width,
            img.naturalHeight || img.height,
            maxWidth,
            quality
          );
          resolve(dataUrl);
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () => reject(new Error('Invalid image file'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}

/**
 * Formats filename strictly as: FRP_<CustomerName>_<MobileNumber>.jpg
 */
export function buildFrpDriveFileName(
  customerName: string,
  mobileNumber: string,
  _dateIso?: string
): string {
  const safeName =
    (customerName || 'Customer')
      .trim()
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'Customer';

  const safeMobile =
    (mobileNumber || '')
      .replace(/[^0-9]/g, '')
      .slice(-12) || 'NoMobile';

  return `FRP_${safeName}_${safeMobile}.jpg`;
}

export function extractGoogleDriveFileId(url?: string | null): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  const patterns = [
    /\/file\/d\/([a-zA-Z0-9_-]{10,})/,
    /[?&]id=([a-zA-Z0-9_-]{10,})/,
    /lh3\.googleusercontent\.com\/d\/([a-zA-Z0-9_-]{10,})/
  ];
  for (const regex of patterns) {
    const match = trimmed.match(regex);
    if (match && match[1]) return match[1];
  }
  return null;
}

/**
 * Converts a Google Drive share URL into a direct renderable thumbnail URL for <img> tags.
 * Preserves local data URLs as-is for offline queued previews.
 */
export function getDriveDisplayImageUrl(url?: string | null): string {
  if (!url) return '';
  if (isBase64ImageUrl(url)) return url;
  const driveId = extractGoogleDriveFileId(url);
  if (driveId) {
    return `https://drive.google.com/thumbnail?id=${driveId}&sz=w1200`;
  }
  return url;
}

/**
 * Fallback <img> source if Drive thumbnail fails to load in a browser.
 */
export function getDriveFallbackImageUrl(url?: string | null): string {
  if (!url) return '';
  const driveId = extractGoogleDriveFileId(url);
  if (driveId) {
    return `https://lh3.googleusercontent.com/d/${driveId}`;
  }
  return url;
}

// ---------------------------------------------------------------------------
// GOOGLE SHEET URL PERSISTENCE
// ---------------------------------------------------------------------------

export function saveCachedFrpSheetUrl(url?: string | null): void {
  if (!url || !isRemoteHttpUrl(url)) return;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(FRP_SHEET_URL_STORAGE_KEY, url.trim());
    }
  } catch {
    // ignore storage errors
  }
}

export function getCachedFrpSheetUrl(records?: FrpRecord[]): string {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(FRP_SHEET_URL_STORAGE_KEY);
      if (saved && isRemoteHttpUrl(saved)) return saved.trim();
    }
  } catch {
    // ignore
  }
  if (records && records.length > 0) {
    const found = records.find((r) => isRemoteHttpUrl(r.sheetUrl));
    if (found?.sheetUrl) {
      saveCachedFrpSheetUrl(found.sheetUrl);
      return found.sheetUrl.trim();
    }
  }
  return '';
}

export function getOpenableFrpSheetUrl(records?: FrpRecord[]): {
  url: string;
  isDirectSheet: boolean;
} {
  const cached = getCachedFrpSheetUrl(records);
  if (cached) {
    return { url: cached, isDirectSheet: true };
  }
  return { url: FRP_SHEET_FALLBACK_DRIVE_URL, isDirectSheet: false };
}

// ---------------------------------------------------------------------------
// INDEXEDDB OFFLINE QUEUE (WITH LOCALSTORAGE FALLBACK)
// ---------------------------------------------------------------------------

function openQueueDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(QUEUE_DB_NAME, QUEUE_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(QUEUE_STORE_NAME)) {
          db.createObjectStore(QUEUE_STORE_NAME, { keyPath: 'recordId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function readFallbackLsQueue(): PendingFrpDriveJob[] {
  try {
    const raw = window.localStorage.getItem(FALLBACK_LS_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeFallbackLsQueue(jobs: PendingFrpDriveJob[]): void {
  try {
    window.localStorage.setItem(FALLBACK_LS_QUEUE_KEY, JSON.stringify(jobs));
  } catch {
    // If localStorage is full, drop base64 blobs only from LS fallback (IDB is primary)
    try {
      const slim = jobs.map((j) => ({
        ...j,
        payload: { ...j.payload, slipBase64: '', docBase64: '', attachments: [] }
      }));
      window.localStorage.setItem(FALLBACK_LS_QUEUE_KEY, JSON.stringify(slim));
    } catch {
      // ignore
    }
  }
}

export async function enqueueFrpDriveJob(job: PendingFrpDriveJob): Promise<void> {
  const db = await openQueueDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(QUEUE_STORE_NAME, 'readwrite');
        tx.objectStore(QUEUE_STORE_NAME).put(job);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    return;
  }

  const existing = readFallbackLsQueue().filter((j) => j.recordId !== job.recordId);
  existing.push(job);
  writeFallbackLsQueue(existing);
}

export async function removeFrpDriveJob(recordId: string): Promise<void> {
  const db = await openQueueDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(QUEUE_STORE_NAME, 'readwrite');
        tx.objectStore(QUEUE_STORE_NAME).delete(recordId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  const lsJobs = readFallbackLsQueue();
  if (lsJobs.some((j) => j.recordId === recordId)) {
    writeFallbackLsQueue(lsJobs.filter((j) => j.recordId !== recordId));
  }
}

export async function getPendingFrpDriveJobs(): Promise<PendingFrpDriveJob[]> {
  const db = await openQueueDb();
  if (db) {
    return new Promise<PendingFrpDriveJob[]>((resolve) => {
      try {
        const tx = db.transaction(QUEUE_STORE_NAME, 'readonly');
        const req = tx.objectStore(QUEUE_STORE_NAME).getAll();
        req.onsuccess = () => {
          const rows = Array.isArray(req.result) ? (req.result as PendingFrpDriveJob[]) : [];
          resolve(rows.sort((a, b) => a.queuedAt.localeCompare(b.queuedAt)));
        };
        req.onerror = () => resolve(readFallbackLsQueue());
      } catch {
        resolve(readFallbackLsQueue());
      }
    });
  }
  return readFallbackLsQueue();
}

export async function getPendingFrpPreview(recordId: string): Promise<string | null> {
  const jobs = await getPendingFrpDriveJobs();
  const match = jobs.find((j) => j.recordId === recordId);
  const p = match?.payload as (FrpAppsScriptPayload & { imageBase64?: string }) | undefined;
  return p?.docBase64 || p?.slipBase64 || p?.imageBase64 || null;
}

export async function getPendingFrpPreviewMap(): Promise<Record<string, string>> {
  const jobs = await getPendingFrpDriveJobs();
  const map: Record<string, string> = {};
  for (const job of jobs) {
    const p = job.payload as (FrpAppsScriptPayload & { imageBase64?: string }) | undefined;
    const preview = p?.docBase64 || p?.slipBase64 || p?.imageBase64;
    if (preview) {
      map[job.recordId] = preview;
    }
  }
  return map;
}

export async function getPendingFrpErrorMap(): Promise<Record<string, string>> {
  const jobs = await getPendingFrpDriveJobs();
  const map: Record<string, string> = {};
  for (const job of jobs) {
    if (job.lastError) {
      map[job.recordId] = job.lastError;
    }
  }
  return map;
}

// ---------------------------------------------------------------------------
// APPS SCRIPT PAYLOAD & CORS-RESILIENT SYNC ENGINE
// ---------------------------------------------------------------------------

export function buildFrpAppsScriptPayload(
  record: FrpRecord,
  images?: string | FrpDualImagePayloadInput,
  enteredBy?: string
): FrpAppsScriptPayload {
  const parsedDate = record.date ? new Date(record.date) : new Date();
  const formattedDateTime = Number.isNaN(parsedDate.getTime())
    ? new Date().toLocaleString('en-IN')
    : parsedDate.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });

  const mobileNumber = record.customerMobile || record.shopkeeperMobile || '';
  const phoneModel = [record.mobileBrand, record.modelName].filter(Boolean).join(' ').trim();
  const docProofLabel = record.documentProofType || 'No';
  const idProofLabel =
    record.idProofType ||
    (record.customerAadhar ? 'Aadhaar Card' : docProofLabel !== 'No' ? docProofLabel : record.billStatus || 'Self Undertaking');

  const bringerTypeLabel =
    record.customerType === 'other_shop' ? 'Other Shop / Dealer' : 'Direct Customer';

  const fileName =
    record.driveFileName ||
    buildFrpDriveFileName(record.customerName, mobileNumber, record.date);

  const rawSlipBase64 =
    typeof images === 'object' && images !== null ? images.slipBase64 : undefined;
  const rawDocBase64 =
    typeof images === 'string'
      ? images
      : typeof images === 'object' && images !== null
        ? images.docBase64
        : undefined;
  const rawAttachments =
    typeof images === 'object' && images !== null && Array.isArray(images.attachments)
      ? images.attachments
      : [];

  const sanitizedAttachments: FrpAttachmentPayload[] = rawAttachments
    .filter((att) => att && isBase64DocumentOrImageUrl(att.base64Data))
    .slice(0, FRP_MAX_ATTACHMENT_FILES)
    .map((att, idx) => ({
      fileName: sanitizeSpreadsheetCell(att.fileName || `Doc_${idx + 1}.jpg`, 140),
      mimeType: sanitizeSpreadsheetCell(att.mimeType || 'image/jpeg', 64),
      base64Data: att.base64Data,
      docType: sanitizeSpreadsheetCell(att.docType || docProofLabel, 64)
    }));

  const firstImageAttachmentBase64 =
    sanitizedAttachments.find((att) => isBase64ImageUrl(att.base64Data))?.base64Data || '';
  const effectiveDocBase64 =
    rawDocBase64 && isBase64ImageUrl(rawDocBase64)
      ? rawDocBase64
      : firstImageAttachmentBase64;

  return {
    token: FRP_APPS_SCRIPT_TOKEN,
    action: 'save_frp_entry',
    jobId: sanitizeSpreadsheetCell(record.tokenNo || record.id, 64),
    dateTime: sanitizeSpreadsheetCell(formattedDateTime, 64),
    bringerType: sanitizeSpreadsheetCell(bringerTypeLabel, 48),
    customerName: sanitizeSpreadsheetCell(record.customerName || 'Walk-in Customer', 140),
    mobileNumber: sanitizeSpreadsheetCell(mobileNumber.replace(/[^0-9]/g, '').slice(-12), 20),
    phoneModel: sanitizeSpreadsheetCell(phoneModel || 'Mobile Device', 160),
    imei: sanitizeSpreadsheetCell((record.imei1 || '').replace(/[^0-9A-Za-z]/g, '').slice(0, 32), 32),
    imei2: sanitizeSpreadsheetCell((record.imei2 || '').replace(/[^0-9A-Za-z]/g, '').slice(0, 32), 32),
    workType: sanitizeSpreadsheetCell(record.workType || 'FRP Unlock', 120),
    idProofType: sanitizeSpreadsheetCell(idProofLabel, 100),
    documentProofType: sanitizeSpreadsheetCell(docProofLabel, 64),
    amount: Math.max(0, Number(record.charge) || 0),
    paymentStatus: sanitizeSpreadsheetCell(`${record.paymentMode || 'Cash'} (${record.status || 'Completed'})`, 80),
    enteredBy: sanitizeSpreadsheetCell(enteredBy || record.verifiedBy || 'Shivaji Mobile', 120),
    fileName,
    slipBase64: rawSlipBase64 && isBase64ImageUrl(rawSlipBase64) ? rawSlipBase64 : '',
    docBase64: effectiveDocBase64,
    attachments: sanitizedAttachments
  };
}

function isLikelyBrowserCorsOrNetworkError(err: unknown): boolean {
  if (!err) return false;
  const name = (err as any)?.name || '';
  const msg = String((err as any)?.message || '').toLowerCase();
  if (name === 'AbortError') return false;
  return (
    name === 'TypeError' ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('load failed') ||
    msg.includes('cors') ||
    msg.includes('opaque')
  );
}

interface AppsScriptPostResult {
  fileUrl?: string;
  slipDriveUrl?: string;
  docDriveUrl?: string;
  docDriveUrls?: string[];
  sheetUrl?: string;
  mode: 'cors' | 'no-cors';
}

/**
 * Posts JSON string with text/plain;charset=utf-8 (avoiding CORS preflight on Google Apps Script)
 * and redirect: 'follow'. Automatically falls back to mode: 'no-cors' with text/plain if the
 * browser blocks reading the Apps Script 302 redirected response.
 */
async function postToFrpAppsScript(
  payload: FrpAppsScriptPayload
): Promise<AppsScriptPostResult> {
  const serializedBody = JSON.stringify(payload);
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 35000);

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
      throw new Error(`Apps Script HTTP ${response.status} ${response.statusText || ''}`.trim());
    }

    const rawText = await response.text();
    const trimmed = rawText.trim();

    if (/^<!doctype html|^<html/i.test(trimmed)) {
      const lower = trimmed.toLowerCase();
      if (lower.includes('accounts.google.com') || lower.includes('sign in')) {
        throw new Error(
          'Apps Script requires sign-in — redeploy Web App with "Who has access: Anyone"'
        );
      }
      if (lower.includes('script function not found') || lower.includes('dopost')) {
        throw new Error('Apps Script doPost() missing or threw an uncaught exception');
      }
      throw new Error('Apps Script returned HTML error page instead of JSON');
    }

    let parsed: Record<string, any> = {};
    if (trimmed) {
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        if (trimmed.toLowerCase().includes('error') || trimmed.toLowerCase().includes('unauthorized')) {
          throw new Error(trimmed.slice(0, 180));
        }
      }
    }

    if (parsed && (parsed.ok === false || parsed.success === false || parsed.status === 'error')) {
      throw new Error(
        String(parsed.error || parsed.message || 'Apps Script rejected request').slice(0, 220)
      );
    }

    const slipDriveUrlCandidate =
      parsed.slipDriveUrl ||
      parsed.slipUrl ||
      parsed.slipFileUrl ||
      parsed.slip_drive_url ||
      parsed.slip_url ||
      parsed.data?.slipDriveUrl ||
      parsed.data?.slipUrl ||
      '';

    const docDriveUrlCandidate =
      parsed.docDriveUrl ||
      parsed.docUrl ||
      parsed.docFileUrl ||
      parsed.doc_drive_url ||
      parsed.doc_url ||
      parsed.documentUrl ||
      parsed.documentDriveUrl ||
      parsed.data?.docDriveUrl ||
      parsed.data?.docUrl ||
      '';

    const rawAttachmentUrls = [
      ...(Array.isArray(parsed.docDriveUrls) ? parsed.docDriveUrls : []),
      ...(Array.isArray(parsed.attachmentUrls) ? parsed.attachmentUrls : []),
      ...(Array.isArray(parsed.documentUrls) ? parsed.documentUrls : []),
      ...(Array.isArray(parsed.data?.docDriveUrls) ? parsed.data.docDriveUrls : []),
      ...(Array.isArray(parsed.data?.attachmentUrls) ? parsed.data.attachmentUrls : [])
    ]
      .filter((u) => isRemoteHttpUrl(u))
      .map((u) => String(u).trim());

    const fileUrlCandidate =
      parsed.fileUrl ||
      parsed.driveUrl ||
      parsed.imageUrl ||
      parsed.photoUrl ||
      parsed.file_url ||
      parsed.data?.fileUrl ||
      '';

    const sheetUrlCandidate =
      parsed.sheetUrl ||
      parsed.spreadsheetUrl ||
      parsed.registerUrl ||
      parsed.sheet_url ||
      parsed.data?.sheetUrl ||
      '';

    const rawFileUrl = isRemoteHttpUrl(fileUrlCandidate) ? String(fileUrlCandidate).trim() : undefined;
    const parsedSlipUrl = isRemoteHttpUrl(slipDriveUrlCandidate)
      ? String(slipDriveUrlCandidate).trim()
      : undefined;
    const parsedDocUrl = isRemoteHttpUrl(docDriveUrlCandidate)
      ? String(docDriveUrlCandidate).trim()
      : undefined;

    const docDriveUrls = Array.from(
      new Set([
        ...(parsedDocUrl ? [parsedDocUrl] : []),
        ...rawAttachmentUrls
      ])
    ).slice(0, 2);

    // Back-compat mapping when older Apps Script only returns a single fileUrl
    const slipDriveUrl =
      parsedSlipUrl ||
      (!parsedDocUrl && payload.slipBase64 && !payload.docBase64 ? rawFileUrl : undefined);
    const docDriveUrl =
      parsedDocUrl ||
      docDriveUrls[0] ||
      (!parsedSlipUrl && payload.docBase64 && !payload.slipBase64 ? rawFileUrl : undefined);
    const fileUrl = rawFileUrl || slipDriveUrl || docDriveUrl;
    const sheetUrl = isRemoteHttpUrl(sheetUrlCandidate) ? String(sheetUrlCandidate).trim() : undefined;

    if (sheetUrl) {
      saveCachedFrpSheetUrl(sheetUrl);
    }

    return { fileUrl, slipDriveUrl, docDriveUrl, docDriveUrls, sheetUrl, mode: 'cors' };
  } catch (primaryErr: any) {
    // If the request timed out, surface a clean timeout error without double-posting
    if (primaryErr?.name === 'AbortError') {
      throw new Error('Request timed out (35s) — check internet or Apps Script speed');
    }

    // Automatic CORS fallback: if browser CORS blocked the 302 redirect response while online,
    // resend with mode: "no-cors" + Content-Type: "text/plain" so Drive & Sheet still receive the payload
    const isOnlineNow = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (isOnlineNow && isLikelyBrowserCorsOrNetworkError(primaryErr)) {
      const fallbackController = new AbortController();
      const fallbackTimer = window.setTimeout(() => fallbackController.abort(), 30000);
      try {
        await fetch(FRP_APPS_SCRIPT_URL, {
          method: 'POST',
          mode: 'no-cors',
          headers: {
            'Content-Type': 'text/plain;charset=utf-8'
          },
          redirect: 'follow',
          body: serializedBody,
          signal: fallbackController.signal
        });
        return { mode: 'no-cors' };
      } catch (fallbackErr: any) {
        const detail =
          fallbackErr?.name === 'AbortError'
            ? 'Fallback timed out (30s)'
            : fallbackErr?.message || primaryErr?.message || 'Network/CORS blocked';
        throw new Error(`CORS & fallback failed: ${detail}`);
      } finally {
        window.clearTimeout(fallbackTimer);
      }
    }

    throw primaryErr;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

/**
 * Generates a lightweight 24x24 valid JPEG data URL for testing end-to-end Drive + Sheet upload.
 */
function createTinyDiagnosticJpegDataUrl(): string {
  const canvas = document.createElement('canvas');
  try {
    canvas.width = 24;
    canvas.height = 24;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#0F766E';
      ctx.fillRect(0, 0, 24, 24);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(6, 6, 12, 12);
      return canvas.toDataURL('image/jpeg', 0.75);
    }
  } catch {
    // ignore canvas failure in headless environments
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
  return '';
}

/**
 * One-tap Owner diagnostic test to verify Google Apps Script Web App reachability,
 * Google Sheet row append, and Google Drive JPEG creation.
 */
export async function testFrpDriveConnection(
  enteredBy: string = 'Owner'
): Promise<FrpDriveTestResult> {
  const startedAt = Date.now();
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      mode: 'error',
      message: 'Device is offline. Connect to internet and tap Test Drive Sync again.',
      error: 'Device is offline',
      latencyMs: 0
    };
  }

  const now = new Date();
  const tinyJpeg = createTinyDiagnosticJpegDataUrl();
  const payload: FrpAppsScriptPayload = {
    token: FRP_APPS_SCRIPT_TOKEN,
    action: 'save_frp_entry',
    jobId: `TEST-${String(Date.now()).slice(-6)}`,
    dateTime: now.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    }),
    bringerType: 'Direct Customer',
    customerName: 'Test Drive Sync',
    mobileNumber: '9999999999',
    phoneModel: 'Connection Verification',
    imei: '000000000000000',
    imei2: '',
    workType: 'FRP Unlock',
    idProofType: 'System Test',
    documentProofType: 'Aadhaar Card',
    amount: 0,
    paymentStatus: 'Test Check',
    enteredBy,
    fileName: 'FRP_Test_Drive_Sync_9999999999.jpg',
    slipBase64: tinyJpeg,
    docBase64: tinyJpeg,
    attachments: tinyJpeg
      ? [
          {
            fileName: 'Test_Aadhaar.jpg',
            mimeType: 'image/jpeg',
            base64Data: tinyJpeg,
            docType: 'Aadhaar Card'
          }
        ]
      : []
  };

  try {
    const res = await postToFrpAppsScript(payload);
    const latencyMs = Date.now() - startedAt;
    if (res.mode === 'no-cors') {
      return {
        ok: true,
        mode: 'no-cors',
        message: `Payload sent via no-cors fallback (${latencyMs}ms). Open FRP Google Sheet to confirm test row & Drive images.`,
        latencyMs
      };
    }
    return {
      ok: true,
      mode: 'cors',
      fileUrl: res.fileUrl,
      slipDriveUrl: res.slipDriveUrl,
      docDriveUrl: res.docDriveUrl,
      sheetUrl: res.sheetUrl,
      message: `Connected & synced (${latencyMs}ms)!${res.sheetUrl ? ' Google Sheet linked.' : ''}${res.slipDriveUrl ? ' Slip saved.' : ''}${res.docDriveUrl ? ' ID Doc saved.' : !res.slipDriveUrl && res.fileUrl ? ' Drive JPEG saved.' : ''}`,
      latencyMs
    };
  } catch (err: any) {
    const latencyMs = Date.now() - startedAt;
    const errMsg = String(err?.message || 'Unknown network error').slice(0, 240);
    return {
      ok: false,
      mode: 'error',
      message: `Sync Failed: ${errMsg}`,
      error: errMsg,
      latencyMs
    };
  }
}

/**
 * Uploads an FRP record (+ optional compressed JPEG/PDF attachments) to Google Drive & Google Sheets.
 * - Offline -> queues in IndexedDB with status 'pending' ('Pending Drive Sync').
 * - Online error -> queues in IndexedDB with status 'failed' and exact error ('Sync Failed: ...').
 * - Success (CORS or no-cors fallback) -> removes queue entry and returns status 'synced'.
 */
export async function syncFrpRecordToDriveAndSheet(
  record: FrpRecord,
  localImages?: string | FrpDualImagePayloadInput,
  enteredBy?: string
): Promise<FrpDriveSyncOutcome> {
  const payload = buildFrpAppsScriptPayload(record, localImages, enteredBy);

  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (isOffline) {
    await enqueueFrpDriveJob({
      recordId: record.id,
      payload,
      queuedAt: new Date().toISOString(),
      retryCount: 0,
      lastError: 'Offline — waiting for internet to sync'
    });
    return {
      status: 'pending',
      fileName: payload.fileName,
      error: 'Offline — waiting for internet to sync'
    };
  }

  try {
    const result = await postToFrpAppsScript(payload);
    await removeFrpDriveJob(record.id);
    return {
      status: 'synced',
      mode: result.mode,
      fileUrl: result.fileUrl,
      slipDriveUrl: result.slipDriveUrl,
      docDriveUrl: result.docDriveUrl,
      docDriveUrls: result.docDriveUrls,
      sheetUrl: result.sheetUrl,
      fileName: payload.fileName
    };
  } catch (err: any) {
    const errMsg = String(err?.message || 'Network error').slice(0, 260);
    await enqueueFrpDriveJob({
      recordId: record.id,
      payload,
      queuedAt: new Date().toISOString(),
      retryCount: 1,
      lastError: errMsg
    });
    return {
      status: 'failed',
      fileName: payload.fileName,
      error: errMsg
    };
  }
}

let isFlushingQueue = false;

/**
 * Flushes all pending/failed IndexedDB FRP Drive/Sheet upload jobs when online.
 * Safe against concurrent calls so duplicate rows are never appended to Google Sheets.
 */
export async function flushFrpDriveQueue(
  onRecordSynced: (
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
  ) => void,
  targetRecordId?: string,
  onRecordFailed?: (recordId: string, errorMessage: string) => void
): Promise<{ syncedCount: number; remainingCount: number; lastError?: string }> {
  if (isFlushingQueue) {
    const current = await getPendingFrpDriveJobs();
    return { syncedCount: 0, remainingCount: current.length };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const current = await getPendingFrpDriveJobs();
    return { syncedCount: 0, remainingCount: current.length, lastError: 'Device is offline' };
  }

  isFlushingQueue = true;
  let syncedCount = 0;
  let lastError: string | undefined;

  try {
    const jobs = await getPendingFrpDriveJobs();
    const toProcess = targetRecordId ? jobs.filter((j) => j.recordId === targetRecordId) : jobs;

    for (const job of toProcess) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) break;

      try {
        const res = await postToFrpAppsScript(job.payload);
        await removeFrpDriveJob(job.recordId);
        syncedCount += 1;
        onRecordSynced(job.recordId, {
          fileUrl: res.fileUrl,
          slipDriveUrl: res.slipDriveUrl,
          docDriveUrl: res.docDriveUrl,
          docDriveUrls: res.docDriveUrls,
          sheetUrl: res.sheetUrl,
          fileName: job.payload.fileName,
          mode: res.mode
        });
      } catch (err: any) {
        const errMsg = String(err?.message || 'Retry failed').slice(0, 260);
        lastError = errMsg;
        await enqueueFrpDriveJob({
          ...job,
          retryCount: (job.retryCount || 0) + 1,
          lastError: errMsg
        });
        onRecordFailed?.(job.recordId, errMsg);
      }
    }

    const remaining = await getPendingFrpDriveJobs();
    return { syncedCount, remainingCount: remaining.length, lastError };
  } finally {
    isFlushingQueue = false;
  }
}

// ---------------------------------------------------------------------------
// PULL / RESTORE EXISTING FRP ROWS FROM GOOGLE SHEET (NON-DESTRUCTIVE)
// ---------------------------------------------------------------------------

export interface FrpSheetPullResult {
  ok: boolean;
  records: FrpRecord[];
  sheetUrl?: string;
  message: string;
  error?: string;
}

function cleanHttpsDriveUrl(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const cleaned = val.replace(/[\r\n\t]+/g, '').trim();
  return /^https:\/\/\S+$/i.test(cleaned) ? cleaned.slice(0, 600) : undefined;
}

function parsePulledDateIso(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return new Date().toISOString();
  const parsed = Date.parse(s);
  if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  return s.slice(0, 64);
}

function splitBrandAndModel(rawPhoneModel: string, rawBrand: string, rawModel: string): {
  mobileBrand: string;
  modelName: string;
} {
  const brand = rawBrand.trim();
  const model = rawModel.trim();
  if (brand && model) {
    return { mobileBrand: brand.slice(0, 80), modelName: model.slice(0, 120) };
  }
  const combined = rawPhoneModel.trim();
  if (!combined) {
    return {
      mobileBrand: (brand || 'Mobile').slice(0, 80),
      modelName: (model || 'Device').slice(0, 120)
    };
  }
  const parts = combined.split(/\s+/);
  if (parts.length >= 2 && !brand) {
    return {
      mobileBrand: parts[0].slice(0, 80),
      modelName: parts.slice(1).join(' ').slice(0, 120)
    };
  }
  return {
    mobileBrand: (brand || parts[0] || 'Mobile').slice(0, 80),
    modelName: (model || combined).slice(0, 120)
  };
}

function parsePaymentAndStatus(rawPayment: string, rawStatus: string): {
  paymentMode: FrpRecord['paymentMode'];
  status: FrpRecord['status'];
} {
  const pLower = rawPayment.toLowerCase();
  const sLower = rawStatus.toLowerCase();
  const paymentMode: FrpRecord['paymentMode'] =
    pLower.includes('upi') || pLower.includes('gpay') || pLower.includes('phonepe')
      ? 'UPI'
      : pLower.includes('card')
        ? 'Card'
        : pLower.includes('pending') || pLower.includes('credit') || pLower.includes('udhaar') || pLower.includes('udhar')
          ? 'Pending'
          : 'Cash';

  const statusSource = sLower || pLower;
  const status: FrpRecord['status'] =
    statusSource.includes('suspicious') || statusSource.includes('rejected')
      ? 'Suspicious / Rejected'
      : statusSource.includes('progress') || statusSource.includes('pending work')
        ? 'In-Progress'
        : 'Completed';

  return { paymentMode, status };
}

function isLikelyFrpSheetHeaderRow(cells: unknown[]): boolean {
  const joined = cells.slice(0, 6).map((c) => String(c ?? '').trim().toLowerCase()).join('|');
  return (
    joined.includes('job id') ||
    joined.includes('token') ||
    joined.includes('customer name') ||
    joined.includes('phone model') ||
    joined.includes('mobile number')
  );
}

function mapObjectRowToFrpRecord(obj: Record<string, any>, index: number): FrpRecord | null {
  const pick = (...keys: string[]): unknown => {
    for (const k of keys) {
      if (obj[k] !== undefined && obj[k] !== null && String(obj[k]).trim() !== '') {
        return obj[k];
      }
      const foundKey = Object.keys(obj).find((ok) => ok.trim().toLowerCase() === k.toLowerCase());
      if (foundKey && obj[foundKey] !== undefined && obj[foundKey] !== null && String(obj[foundKey]).trim() !== '') {
        return obj[foundKey];
      }
    }
    return '';
  };

  const customerName = String(
    pick('customerName', 'Customer Name', 'customer', 'shopName', 'Shop Name', 'shopkeeperName')
  ).trim();
  const phoneModelCombined = String(
    pick('phoneModel', 'Phone Model', 'Device Model', 'device', 'model')
  ).trim();
  const rawBrand = String(pick('mobileBrand', 'Brand', 'Mobile Brand')).trim();
  const rawModel = String(pick('modelName', 'Model Name', 'Model')).trim();
  const imei1 = String(pick('imei1', 'imei', 'IMEI', 'IMEI 1')).trim().slice(0, 128);
  const imei2 = String(pick('imei2', 'IMEI 2')).trim().slice(0, 128);
  const rawToken = String(pick('tokenNo', 'jobId', 'Job ID', 'Token No', 'Token')).trim().slice(0, 64);
  const rawId = String(pick('id', 'recordId', '_id', 'ID')).trim();

  if (!customerName && !phoneModelCombined && !rawModel && !imei1 && !rawToken && !rawId) {
    return null;
  }

  // Deterministic Firestore-safe ID (strictly ^[a-zA-Z0-9_-]+$) so repeat pulls merge instead of duplicating
  const idSeed = rawId || (rawToken ? `frp_sheet_${rawToken}` : '');
  const safeId = idSeed
    ? idSeed.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100)
    : `frp_sheet_${Date.now().toString(36)}_${index}`;

  const bringerRaw = String(pick('customerType', 'bringerType', 'Bringer Type', 'Type')).toLowerCase();
  const customerType: FrpRecord['customerType'] =
    bringerRaw.includes('shop') || bringerRaw.includes('dealer') ? 'other_shop' : 'direct_customer';

  const { mobileBrand, modelName } = splitBrandAndModel(phoneModelCombined, rawBrand, rawModel);
  const rawPayment = String(pick('paymentMode', 'paymentStatus', 'Payment Status', 'Payment Mode', 'Payment'));
  const rawStatus = String(pick('status', 'Status'));
  const { paymentMode, status } = parsePaymentAndStatus(rawPayment, rawStatus);

  const rawCharge = String(pick('charge', 'amount', 'Amount', 'Price', 'Fee')).replace(/[₹,\s]/g, '');
  const chargeNum = Number(rawCharge);
  const charge = Number.isFinite(chargeNum) && chargeNum >= 0 ? Math.min(10000000, chargeNum) : 0;

  const slipDriveUrl = cleanHttpsDriveUrl(pick('slipDriveUrl', 'slipUrl', 'Slip URL', 'Slip Link', 'Slip Drive URL'));
  const docDriveUrl = cleanHttpsDriveUrl(
    pick('docDriveUrl', 'docUrl', 'Document URL', 'Doc URL', 'ID Proof URL', 'ID Doc Link', 'Document Drive URL')
  );
  const fileUrl =
    cleanHttpsDriveUrl(pick('fileUrl', 'driveUrl', 'Drive Link', 'Drive URL', 'File URL', 'Photo URL')) ||
    slipDriveUrl ||
    docDriveUrl;
  const sheetUrl = cleanHttpsDriveUrl(pick('sheetUrl', 'Sheet URL', 'Spreadsheet URL'));

  const docUrlsArr = Array.isArray(obj.docDriveUrls)
    ? obj.docDriveUrls.map((u: unknown) => cleanHttpsDriveUrl(u)).filter((u: string | undefined): u is string => Boolean(u)).slice(0, 2)
    : docDriveUrl
      ? [docDriveUrl]
      : undefined;

  const rawDocProof = String(pick('documentProofType', 'Document Proof', 'Document Proof Type', 'Doc Type')).trim();
  const validDocProof = ['Aadhaar Card', 'Mobile Purchase Bill', 'Both (Aadhaar + Bill)', 'No'].includes(rawDocProof)
    ? (rawDocProof as FrpRecord['documentProofType'])
    : undefined;

  const mobileNumber = String(
    pick('customerMobile', 'mobileNumber', 'Mobile Number', 'Mobile', 'Phone', 'shopkeeperMobile')
  ).trim().slice(0, 40);

  return {
    id: safeId,
    tokenNo: rawToken || `FRP-${safeId.slice(-4).toUpperCase()}`,
    date: parsePulledDateIso(pick('date', 'dateTime', 'Date / Time', 'Date', 'Timestamp', 'createdAt')),
    customerType,
    customerName: (customerName || 'Walk-in Customer').slice(0, 150),
    customerMobile: mobileNumber,
    customerAadhar: String(pick('customerAadhar', 'Aadhaar', 'Aadhar')).trim().slice(0, 128),
    customerAddress: String(pick('customerAddress', 'Address')).trim().slice(0, 400),
    idProofType: String(
      pick('idProofType', 'ID Proof Type', 'ID Proof') ||
        (customerType === 'other_shop' ? 'No ID (Shop Dealer)' : 'Aadhaar Card')
    ).trim().slice(0, 64) as FrpRecord['idProofType'],
    idProofNumber: String(pick('idProofNumber', 'ID Proof Number', 'ID Number')).trim().slice(0, 128),
    customerPhotoUrl: cleanHttpsDriveUrl(pick('customerPhotoUrl', 'Customer Photo URL')),
    fileUrl,
    slipDriveUrl,
    docDriveUrl,
    docDriveUrls: docUrlsArr && docUrlsArr.length > 0 ? docUrlsArr : undefined,
    sheetUrl,
    driveSyncStatus: fileUrl || slipDriveUrl || docDriveUrl ? 'synced' : undefined,
    driveFileName: String(pick('driveFileName', 'File Name')).trim().slice(0, 180) || undefined,
    shopName: String(pick('shopName', 'Shop Name')).trim().slice(0, 150),
    shopkeeperName: String(pick('shopkeeperName', 'Shopkeeper Name')).trim().slice(0, 150),
    shopkeeperMobile: String(pick('shopkeeperMobile', 'Shopkeeper Mobile')).trim().slice(0, 40),
    mobileBrand,
    modelName,
    basebandVersion: String(pick('basebandVersion', 'Baseband')).trim().slice(0, 120),
    androidVersion: String(pick('androidVersion', 'Android Version')).trim().slice(0, 64),
    imei1,
    imei2,
    serialNumber: String(pick('serialNumber', 'Serial Number', 'SN')).trim().slice(0, 120),
    billStatus: String(pick('billStatus', 'Bill Status') || 'other').trim().slice(0, 64) as FrpRecord['billStatus'],
    ...(validDocProof ? { documentProofType: validDocProof } : {}),
    workType: String(pick('workType', 'Work Type', 'Service') || 'FRP Unlock').trim().slice(0, 120),
    charge,
    paymentMode,
    status,
    technicianNotes: String(pick('technicianNotes', 'technicalNotes', 'Notes', 'Technical Notes')).trim().slice(0, 1000),
    declarationAccepted: obj.declarationAccepted === false ? false : true,
    verifiedBy: String(pick('verifiedBy', 'enteredBy', 'Entered By', 'Verified By') || 'Sheet Import').trim().slice(0, 120)
  };
}

function parsePulledFrpPayload(parsed: any): FrpRecord[] {
  const candidates = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.records)
      ? parsed.records
      : Array.isArray(parsed?.frpRecords)
        ? parsed.frpRecords
        : Array.isArray(parsed?.frp_records)
          ? parsed.frp_records
          : Array.isArray(parsed?.rows)
            ? parsed.rows
            : Array.isArray(parsed?.data)
              ? parsed.data
              : Array.isArray(parsed?.items)
                ? parsed.items
                : [];

  if (candidates.length === 0) return [];

  // Handle 2D spreadsheet array (e.g. from Sheet.getDataRange().getValues())
  if (Array.isArray(candidates[0])) {
    const rows = candidates as unknown[][];
    const hasHeader = isLikelyFrpSheetHeaderRow(rows[0]);
    const defaultHeaders = [
      'Date / Time',
      'Job ID',
      'Bringer Type',
      'Customer Name',
      'Mobile Number',
      'Phone Model',
      'IMEI',
      'Work Type',
      'ID Proof Type',
      'Document Proof',
      'Amount',
      'Payment Status',
      'Entered By',
      'Drive Link',
      'Slip URL',
      'Document URL'
    ];
    const headers = hasHeader
      ? rows[0].map((h) => String(h ?? '').trim())
      : Array.isArray(parsed?.headers)
        ? (parsed.headers as unknown[]).map((h) => String(h ?? '').trim())
        : defaultHeaders;
    const dataRows = hasHeader ? rows.slice(1) : rows;
    const results: FrpRecord[] = [];
    dataRows.forEach((rowCells, idx) => {
      if (!Array.isArray(rowCells) || rowCells.every((c) => String(c ?? '').trim() === '')) return;
      const obj: Record<string, any> = {};
      headers.forEach((h, cIdx) => {
        if (h) obj[h] = rowCells[cIdx];
      });
      const rec = mapObjectRowToFrpRecord(obj, idx);
      if (rec) results.push(rec);
    });
    return results;
  }

  // Handle array of JSON objects
  const results: FrpRecord[] = [];
  candidates.forEach((item: unknown, idx: number) => {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const rec = mapObjectRowToFrpRecord(item as Record<string, any>, idx);
      if (rec) results.push(rec);
    }
  });
  return results;
}

/**
 * Fetches all existing FRP rows from the "Shivaji Mobile FRP Register" Google Sheet
 * via the existing FRP_APPS_SCRIPT_URL Web App endpoint.
 */
export async function pullFrpFromGoogleSheet(): Promise<FrpSheetPullResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      records: [],
      message: 'You are offline. Connect to internet to pull FRP records from Google Sheet.',
      error: 'Offline'
    };
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 35000);

  try {
    const response = await fetch(FRP_APPS_SCRIPT_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      redirect: 'follow',
      body: JSON.stringify({
        token: FRP_APPS_SCRIPT_TOKEN,
        action: 'pull_frp_from_sheet'
      }),
      signal: controller.signal
    });

    if (!response.ok) {
      return {
        ok: false,
        records: [],
        message: `Google Sheet pull failed (HTTP ${response.status}). Check your Apps Script deployment.`,
        error: `HTTP ${response.status}`
      };
    }

    const rawText = (await response.text()).trim();
    if (!rawText || (!rawText.startsWith('{') && !rawText.startsWith('['))) {
      const lower = rawText.toLowerCase();
      if (lower.includes('accounts.google.com') || lower.includes('sign in')) {
        return {
          ok: false,
          records: [],
          message: 'Apps Script requires sign-in. Redeploy Web App with "Who has access: Anyone".',
          error: 'Auth required'
        };
      }
      return {
        ok: false,
        records: [],
        message:
          'Apps Script did not return JSON FRP rows. Make sure your Apps Script handles action "pull_frp_from_sheet" and is deployed with "Anyone" access.',
        error: 'Non-JSON response'
      };
    }

    const parsed = JSON.parse(rawText);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      if (parsed.ok === false || parsed.success === false || parsed.status === 'error' || parsed.error) {
        const msg = String(parsed.error || parsed.message || 'Apps Script rejected pull_frp_from_sheet');
        return {
          ok: false,
          records: [],
          message: `Google Sheet pull error: ${msg}`,
          error: msg
        };
      }
    }

    const sheetUrlCandidate =
      parsed?.sheetUrl || parsed?.spreadsheetUrl || parsed?.registerUrl || parsed?.sheet_url || '';
    const sheetUrl = cleanHttpsDriveUrl(sheetUrlCandidate);
    if (sheetUrl) {
      saveCachedFrpSheetUrl(sheetUrl);
    }

    const records = parsePulledFrpPayload(parsed);
    return {
      ok: true,
      records,
      sheetUrl,
      message:
        records.length > 0
          ? `Fetched ${records.length} FRP record(s) from Google Sheet.`
          : 'Connected to Google Sheet, but no FRP rows were found.'
    };
  } catch (err: any) {
    const msg =
      err?.name === 'AbortError'
        ? 'Request timed out (35s) while pulling from Google Sheet.'
        : 'Could not read FRP rows from Google Sheet. Check internet and make sure Apps Script supports "pull_frp_from_sheet" with "Anyone" access.';
    return {
      ok: false,
      records: [],
      message: msg,
      error: String(err?.message || msg)
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}
