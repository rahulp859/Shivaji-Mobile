import { CustomerType, FrpAttachmentItem } from '../types';

export interface FrpLocalAssetBundle {
  recordId: string;
  livePhotoDataUrl?: string;
  docPhotoDataUrl?: string;
  attachments?: FrpAttachmentItem[];
  signatureDataUrl?: string;
  capturedAt?: string;
  updatedAt: string;
}

const ASSET_DB_NAME = 'shivaji_frp_local_assets_db';
const ASSET_DB_VERSION = 1;
const ASSET_STORE_NAME = 'frp_media';

const memoryCache = new Map<string, FrpLocalAssetBundle>();

function openAssetDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(ASSET_DB_NAME, ASSET_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(ASSET_STORE_NAME)) {
          db.createObjectStore(ASSET_STORE_NAME, { keyPath: 'recordId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveFrpLocalAssets(
  recordId: string,
  assets: {
    livePhotoDataUrl?: string;
    docPhotoDataUrl?: string;
    attachments?: FrpAttachmentItem[];
    signatureDataUrl?: string;
    capturedAt?: string;
  }
): Promise<void> {
  if (!recordId) return;
  const existing = memoryCache.get(recordId);
  const bundle: FrpLocalAssetBundle = {
    recordId,
    livePhotoDataUrl:
      assets.livePhotoDataUrl !== undefined
        ? assets.livePhotoDataUrl
        : existing?.livePhotoDataUrl,
    docPhotoDataUrl:
      assets.docPhotoDataUrl !== undefined
        ? assets.docPhotoDataUrl
        : existing?.docPhotoDataUrl,
    attachments:
      assets.attachments !== undefined
        ? assets.attachments
        : existing?.attachments,
    signatureDataUrl:
      assets.signatureDataUrl !== undefined
        ? assets.signatureDataUrl
        : existing?.signatureDataUrl,
    capturedAt: assets.capturedAt || existing?.capturedAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  memoryCache.set(recordId, bundle);

  const db = await openAssetDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(ASSET_STORE_NAME, 'readwrite');
      tx.objectStore(ASSET_STORE_NAME).put(bundle);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function getFrpLocalAssets(recordId: string): Promise<FrpLocalAssetBundle | null> {
  if (!recordId) return null;
  if (memoryCache.has(recordId)) {
    return memoryCache.get(recordId) || null;
  }
  const db = await openAssetDb();
  if (!db) return null;
  return new Promise<FrpLocalAssetBundle | null>((resolve) => {
    try {
      const tx = db.transaction(ASSET_STORE_NAME, 'readonly');
      const req = tx.objectStore(ASSET_STORE_NAME).get(recordId);
      req.onsuccess = () => {
        const found = (req.result as FrpLocalAssetBundle | undefined) || null;
        if (found) memoryCache.set(recordId, found);
        resolve(found);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function getAllFrpLocalAssetsMap(): Promise<Record<string, FrpLocalAssetBundle>> {
  const map: Record<string, FrpLocalAssetBundle> = {};
  memoryCache.forEach((val, key) => {
    map[key] = val;
  });
  const db = await openAssetDb();
  if (!db) return map;
  return new Promise<Record<string, FrpLocalAssetBundle>>((resolve) => {
    try {
      const tx = db.transaction(ASSET_STORE_NAME, 'readonly');
      const req = tx.objectStore(ASSET_STORE_NAME).getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? (req.result as FrpLocalAssetBundle[]) : [];
        for (const row of rows) {
          if (row?.recordId) {
            map[row.recordId] = row;
            memoryCache.set(row.recordId, row);
          }
        }
        resolve(map);
      };
      req.onerror = () => resolve(map);
    } catch {
      resolve(map);
    }
  });
}

export async function deleteFrpLocalAssets(recordId: string): Promise<void> {
  if (!recordId) return;
  memoryCache.delete(recordId);
  const db = await openAssetDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(ASSET_STORE_NAME, 'readwrite');
      tx.objectStore(ASSET_STORE_NAME).delete(recordId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function formatCounterDateTime(dateInput?: string | Date): string {
  const d = dateInput ? new Date(dateInput) : new Date();
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  return safe.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
}

/**
 * Draws a captured camera video frame or image onto an HTML5 canvas,
 * stamps the live counter Date & Time watermark at the bottom, and
 * exports a crisp compressed JPEG for slip rendering and Google Drive archival.
 */
export function stampDateTimeOnLivePhoto(
  source: HTMLVideoElement | HTMLImageElement,
  naturalW: number,
  naturalH: number,
  options?: {
    mirror?: boolean;
    label?: string;
    maxWidth?: number;
    quality?: number;
    timestamp?: Date;
  }
): string {
  const maxWidth = options?.maxWidth ?? 900;
  const quality = options?.quality ?? 0.8;
  const safeW = Math.max(1, naturalW || 640);
  const safeH = Math.max(1, naturalH || 480);

  let targetW = safeW;
  let targetH = safeH;
  if (targetW > maxWidth) {
    const scale = maxWidth / targetW;
    targetW = Math.max(1, Math.round(targetW * scale));
    targetH = Math.max(1, Math.round(targetH * scale));
  }
  const maxH = 1200;
  if (targetH > maxH) {
    const scale = maxH / targetH;
    targetW = Math.max(1, Math.round(targetW * scale));
    targetH = Math.max(1, Math.round(targetH * scale));
  }

  const canvas = document.createElement('canvas');
  try {
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');

    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, targetW, targetH);

    ctx.save();
    if (options?.mirror) {
      ctx.translate(targetW, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(source, 0, 0, targetW, targetH);
    ctx.restore();

    // Stamp clean dark translucent timestamp bar at bottom of photo
    const stampText = `${options?.label || 'SHIVAJI MOBILE LIVE'}  •  ${formatCounterDateTime(options?.timestamp || new Date())}`;
    const barHeight = Math.max(30, Math.round(targetH * 0.085));
    const fontSize = Math.max(12, Math.min(22, Math.round(barHeight * 0.46)));

    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.fillRect(0, targetH - barHeight, targetW, barHeight);

    // Subtle top orange accent line on timestamp bar
    ctx.fillStyle = '#F97316';
    ctx.fillRect(0, targetH - barHeight, targetW, 2);

    ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(stampText, targetW / 2, targetH - barHeight / 2 + 1, targetW - 20);

    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export function stampDateTimeOnFile(
  file: File,
  label?: string
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const stamped = stampDateTimeOnLivePhoto(
            img,
            img.naturalWidth || img.width,
            img.naturalHeight || img.height,
            { label: label || 'SHIVAJI MOBILE LIVE', maxWidth: 900, quality: 0.8 }
          );
          resolve(stamped);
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

export interface HindiLegalUndertaking {
  headingHindi: string;
  headingEnglish: string;
  bodyHindi: string;
  signerLabel: string;
  checkboxLabel: string;
  photoTitle: string;
}

export function getHindiLegalUndertaking(customerType: CustomerType | string): HindiLegalUndertaking {
  if (customerType === 'other_shop') {
    return {
      headingHindi: 'दुकानदार / डीलर कानूनी क्षतिपूर्ति शपथ-पत्र',
      headingEnglish: 'DEALER / SHOPKEEPER INDEMNITY DECLARATION',
      bodyHindi:
        'मैं (दुकानदार / डीलर) यह पूर्ण जिम्मेदारी एवं शपथ-पूर्वक घोषणा करता हूँ कि मेरे द्वारा सॉफ्टवेयर / FRP अनलॉकिंग कार्य हेतु लाया गया यह मोबाइल फोन मेरे ग्राहक / दुकान के माध्यम से प्राप्त हुआ है। इस डिवाइस के स्वामित्व, बिल, पहचान एवं वैधता की 100% सम्पूर्ण कानूनी एवं पुलिस जिम्मेदारी मेरी (लाने वाले दुकानदार/डीलर की) स्वयं की होगी। यह फोन किसी भी चोरी अथवा साइबर/आपराधिक गतिविधि में संलिप्त पाए जाने पर Shivaji Mobile की कोई जिम्मेदारी नहीं होगी तथा समस्त पुलिस एवं कानूनी जवाबदेही मेरी स्वयं की होगी।',
      signerLabel: 'Dealer / Shopkeeper Signature',
      checkboxLabel: 'Dealer Indemnity verified & Live Photo + Signature recorded (डीलर जिम्मेदारी स्वीकृत)',
      photoTitle: 'DEALER LIVE PHOTO'
    };
  }

  return {
    headingHindi: 'ग्राहक स्व-घोषणा एवं स्वामित्व शपथ-पत्र',
    headingEnglish: 'CUSTOMER OWNERSHIP DECLARATION & UNDERTAKING',
    bodyHindi:
      'मैं प्रमाणित करता/करती हूँ कि मैं इस मोबाइल फोन का वास्तविक एवं वैध स्वामी हूँ। यह फोन किसी भी प्रकार की चोरी, लूट, साइबर अपराध अथवा गैरकानूनी गतिविधि से संबंधित नहीं है। मैंने अपना पैटर्न/पासवर्ड/गूगल अकाउंट भूल जाने के कारण इसे अनलॉकिंग / सॉफ्टवेयर कार्य हेतु Shivaji Mobile को दिया है। इस डिवाइस के स्वामित्व अथवा भविष्य में किसी भी पुलिस या कानूनी कार्यवाही की 100% सम्पूर्ण जिम्मेदारी मेरी स्वयं की होगी।',
    signerLabel: 'Customer Signature',
    checkboxLabel: 'Customer ID verified & Undertaking signed (ग्राहक शपथ-पत्र स्वीकृत)',
    photoTitle: 'CUSTOMER LIVE PHOTO'
  };
}
