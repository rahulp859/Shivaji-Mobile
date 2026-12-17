import { toBlob } from 'html-to-image';
import { openSafeUrl } from '../components/AppDialogProvider';
import { sanitizeWhatsAppText } from './security';

/**
 * Checks whether a raw mobile number contains at least 10 digits.
 */
export function isValidWhatsAppPhone(rawPhone?: string): boolean {
  const digits = (rawPhone || '').replace(/\D/g, '');
  if (digits.length === 10) return true;
  if (digits.length === 11 && digits.startsWith('0')) return true;
  if (digits.length >= 12 && digits.startsWith('91')) return true;
  return digits.length >= 10;
}

/**
 * Formats an Indian or international phone number cleanly for WhatsApp wa.me links.
 * Strips spaces/dashes and automatically prefixes 10-digit Indian numbers with `91`
 * (e.g. `98765-43210` -> `919876543210`). Returns empty string if < 10 digits.
 */
export function formatPhoneForWhatsApp(rawPhone?: string): string {
  const digits = (rawPhone || '').replace(/\D/g, '');
  if (digits.length < 10) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  if (digits.length > 12 && digits.startsWith('91')) return `91${digits.slice(-10)}`;
  return digits;
}

/**
 * Builds a clean WhatsApp direct chat URL (`https://wa.me/91<phone>?text=...`).
 */
export function buildWhatsAppTextUrl(phone: string | undefined, text: string): string {
  const cleanPhone = formatPhoneForWhatsApp(phone);
  const safeText = sanitizeWhatsAppText(text || '', 3500);
  const encodedText = encodeURIComponent(safeText);
  return cleanPhone
    ? `https://wa.me/${cleanPhone}?text=${encodedText}`
    : `https://wa.me/?text=${encodedText}`;
}

export interface ShareImageOptions {
  elementId: string;
  fileName: string;
  phone?: string;
  text?: string;
  title?: string;
  pixelRatio?: number;
  backgroundColor?: string;
  /** Only set true for non-customer broadcasts (e.g. promo posters without a target phone). */
  preferSystemShare?: boolean;
}

export interface ShareImageResult {
  method: 'clipboard-whatsapp' | 'download-fallback' | 'native-share' | 'cancelled';
  copiedToClipboard?: boolean;
  message: string;
}

async function waitForImagesLoaded(node: HTMLElement): Promise<void> {
  const images = Array.from(node.querySelectorAll('img'));
  await Promise.all(
    images.map((img) => {
      if (img.complete && img.naturalWidth > 0) return Promise.resolve();
      return new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 1800);
        const done = () => {
          window.clearTimeout(timer);
          resolve();
        };
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
      });
    })
  );
}

async function renderElementToPngBlob({
  elementId,
  pixelRatio = 3,
  backgroundColor
}: {
  elementId: string;
  pixelRatio?: number;
  backgroundColor?: string;
}): Promise<Blob> {
  const node = document.getElementById(elementId);
  if (!node) {
    throw new Error(`Receipt template (${elementId}) was not found.`);
  }

  await waitForImagesLoaded(node);
  await new Promise((resolve) => window.setTimeout(resolve, 80));

  const computedBg =
    backgroundColor ||
    node.style.backgroundColor ||
    window.getComputedStyle(node).backgroundColor ||
    '#F7F5F0';
  const captureWidth = node.offsetWidth || undefined;
  const captureHeight = node.offsetHeight || undefined;

  const tryCapture = async (ratio: number): Promise<Blob | null> =>
    toBlob(node, {
      pixelRatio: ratio,
      width: captureWidth,
      height: captureHeight,
      backgroundColor: computedBg,
      cacheBust: true,
      skipAutoScale: true
    });

  let blob: Blob | null = null;
  try {
    blob = await tryCapture(pixelRatio);
  } catch {
    // Retry at 2x ratio for low-RAM Android WebView devices
    if (pixelRatio > 2) {
      blob = await tryCapture(2);
    } else {
      throw new Error('Could not render receipt PNG image.');
    }
  }

  if (!blob && pixelRatio > 2) {
    blob = await tryCapture(2).catch(() => null);
  }

  if (!blob) {
    throw new Error('Could not render receipt PNG image.');
  }

  return blob;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:')) {
        resolve(reader.result);
      } else {
        reject(new Error('Could not encode PNG data URL.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read PNG blob.'));
    reader.readAsDataURL(blob);
  });
}

function clickDownloadAnchor(href: string, safeFileName: string): void {
  const link = document.createElement('a');
  link.href = href;
  link.download = safeFileName;
  link.rel = 'noopener noreferrer';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    if (link.parentNode) link.parentNode.removeChild(link);
  }, 150);
}

/**
 * Reliable PNG download that works across Desktop browsers, Mobile Chrome, and Android WebViews.
 * Falls back from Blob URL to Base64 Data URL if Blob URL downloads fail.
 */
export async function triggerBlobDownload(blob: Blob, safeFileName: string): Promise<boolean> {
  try {
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const objectUrl = URL.createObjectURL(blob);
      try {
        clickDownloadAnchor(objectUrl, safeFileName);
        return true;
      } finally {
        window.setTimeout(() => {
          try {
            URL.revokeObjectURL(objectUrl);
          } catch {
            // ignore
          }
        }, 4000);
      }
    }
  } catch {
    // Fall through to data URL fallback
  }

  try {
    const dataUrl = await blobToDataUrl(blob);
    clickDownloadAnchor(dataUrl, safeFileName);
    return true;
  } catch {
    return false;
  }
}

/**
 * Safely attempts to copy a PNG Blob to the system clipboard.
 * Returns `false` silently without throwing if Android WebView or browser blocks clipboard image writes.
 */
export async function copyPngBlobToClipboard(blob: Blob): Promise<boolean> {
  try {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
    if (window.isSecureContext === false) return false;
    if (!navigator.clipboard || typeof navigator.clipboard.write !== 'function') return false;
    if (typeof ClipboardItem === 'undefined') return false;

    const pngBlob = blob.type === 'image/png' ? blob : new Blob([blob], { type: 'image/png' });
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Safe native file share via `navigator.share({ files })` with full WebView error guards.
 */
async function tryNativeFileShare(
  blob: Blob,
  safeFileName: string,
  title: string,
  text: string
): Promise<'shared' | 'cancelled' | 'unsupported'> {
  try {
    if (typeof navigator === 'undefined' || typeof File === 'undefined') return 'unsupported';
    const nav = navigator as Navigator & {
      canShare?: (data?: ShareData) => boolean;
    };
    if (typeof nav.share !== 'function') return 'unsupported';

    const file = new File([blob], safeFileName, { type: 'image/png' });
    let canShareFiles = false;
    try {
      canShareFiles = typeof nav.canShare === 'function' ? nav.canShare({ files: [file] }) : false;
    } catch {
      canShareFiles = false;
    }
    if (!canShareFiles) return 'unsupported';

    await nav.share({
      files: [file],
      title: sanitizeWhatsAppText(title, 160),
      text: text ? sanitizeWhatsAppText(text, 3500) : undefined
    });
    return 'shared';
  } catch (err: any) {
    if (err?.name === 'AbortError') return 'cancelled';
    return 'unsupported';
  }
}

/**
 * Primary Smart WhatsApp Image Share workflow:
 * 1) Renders HD Receipt/Slip PNG blob (with automatic 2x fallback on low-RAM WebViews).
 * 2) Copies PNG image directly to device clipboard (`navigator.clipboard.write`),
 *    falling back cleanly to auto-downloading the PNG if WebView restricts clipboard writes.
 * 3) Immediately opens `https://wa.me/91<cleanMobileNumber>?text=<encodedSummary>`
 *    via `window.open(..., '_blank', 'noopener,noreferrer')` so Android WebView / APK
 *    launches the native WhatsApp app directly into that customer's chat.
 */
export async function shareElementAsWhatsAppImage({
  elementId,
  fileName,
  phone,
  text = '',
  title = 'Shivaji Mobile Receipt',
  pixelRatio = 3,
  backgroundColor,
  preferSystemShare = false
}: ShareImageOptions): Promise<ShareImageResult> {
  if (preferSystemShare) {
    return shareElementViaSystemSheet({
      elementId,
      fileName,
      phone,
      text,
      title,
      pixelRatio,
      backgroundColor
    });
  }

  const blob = await renderElementToPngBlob({ elementId, pixelRatio, backgroundColor });
  const safeFileName = fileName.endsWith('.png') ? fileName : `${fileName}.png`;

  // 1. Copy HD PNG directly to clipboard (best-effort, zero errors if WebView blocks it)
  const copiedToClipboard = await copyPngBlobToClipboard(blob);

  // 2. Fallback to auto-download ONLY if clipboard image write is blocked/unsupported
  let downloadedFallback = false;
  if (!copiedToClipboard) {
    downloadedFallback = await triggerBlobDownload(blob, safeFileName);
  }

  // 3. Immediately open the exact customer's WhatsApp chat with encoded summary
  const waUrl = buildWhatsAppTextUrl(phone, text);
  openSafeUrl(waUrl);

  return {
    method: copiedToClipboard ? 'clipboard-whatsapp' : 'download-fallback',
    copiedToClipboard,
    message: copiedToClipboard
      ? "Bill image copied! Paste directly in customer's WhatsApp chat."
      : downloadedFallback
      ? "Bill image downloaded! Attach directly in customer's WhatsApp chat."
      : "Opened customer's WhatsApp chat! Use 'Download PNG' or 'Share File' if needed."
  };
}

/**
 * Secondary 'Share File' option: triggers native `navigator.share({ files: [pngFile] })`
 * for sharing to other apps when needed, falling back cleanly to PNG download if unsupported.
 */
export async function shareElementViaSystemSheet({
  elementId,
  fileName,
  text = '',
  title = 'Shivaji Mobile Receipt',
  pixelRatio = 3,
  backgroundColor
}: ShareImageOptions): Promise<ShareImageResult> {
  const blob = await renderElementToPngBlob({ elementId, pixelRatio, backgroundColor });
  const safeFileName = fileName.endsWith('.png') ? fileName : `${fileName}.png`;

  const nativeResult = await tryNativeFileShare(blob, safeFileName, title, text);
  if (nativeResult === 'shared') {
    return {
      method: 'native-share',
      message: 'Receipt image shared successfully!'
    };
  }
  if (nativeResult === 'cancelled') {
    return {
      method: 'cancelled',
      message: 'Share cancelled.'
    };
  }

  const downloaded = await triggerBlobDownload(blob, safeFileName);
  return {
    method: 'download-fallback',
    message: downloaded
      ? 'System file share is unavailable here — HD PNG downloaded instead.'
      : 'Could not open system share sheet on this device.'
  };
}

/**
 * 1-Click Khata WhatsApp Reminder workflow:
 * 1) If `navigator.share` + `navigator.canShare({ files })` support sharing image files,
 *    renders the Shivaji Mobile QR receipt card PNG and shares image + structured text directly.
 * 2) Otherwise, opens `https://wa.me/91<mobile>?text=...` directly via `openSafeUrl`
 *    (also copying the PNG to clipboard best-effort so desktop users can paste if desired).
 */
export async function shareKhataReminderNativeOrWhatsApp({
  elementId,
  fileName,
  phone,
  text,
  title = 'Shivaji Mobile Payment Reminder',
  pixelRatio = 2,
  backgroundColor = '#F7F5F0'
}: ShareImageOptions): Promise<ShareImageResult> {
  const safeFileName = fileName.endsWith('.png') ? fileName : `${fileName}.png`;

  let blob: Blob | null = null;
  try {
    blob = await renderElementToPngBlob({ elementId, pixelRatio, backgroundColor });
  } catch {
    blob = null;
  }

  if (blob) {
    const nativeResult = await tryNativeFileShare(blob, safeFileName, title, text || '');
    if (nativeResult === 'shared') {
      return {
        method: 'native-share',
        message: 'Payment QR receipt & reminder shared!'
      };
    }
    if (nativeResult === 'cancelled') {
      return {
        method: 'cancelled',
        message: 'Share cancelled.'
      };
    }
  }

  const copiedToClipboard = blob ? await copyPngBlobToClipboard(blob) : false;
  const waUrl = buildWhatsAppTextUrl(phone, text || '');
  openSafeUrl(waUrl);

  return {
    method: copiedToClipboard ? 'clipboard-whatsapp' : 'download-fallback',
    copiedToClipboard,
    message: copiedToClipboard
      ? 'WhatsApp reminder opened & QR receipt copied to clipboard (paste if needed).'
      : 'WhatsApp reminder opened directly in customer chat!'
  };
}

/**
 * Captures the rendered Receipt Template card as a crisp PNG image and shares it on WhatsApp:
 * 1) Uses `navigator.share({ files: [receiptFile], text })` when supported with file sharing.
 * 2) If file share is unsupported (desktop browser / restricted WebView), automatically downloads
 *    the Receipt Template image AND opens `https://wa.me/91<mobileNumber>?text=...` with the formatted summary.
 */
export async function shareReceiptCardViaWhatsApp({
  elementId,
  fileName,
  phone,
  text = '',
  title = 'Shivaji Mobile Receipt',
  pixelRatio = 2.5,
  backgroundColor = '#F7F5F0'
}: ShareImageOptions): Promise<ShareImageResult> {
  const blob = await renderElementToPngBlob({ elementId, pixelRatio, backgroundColor });
  const safeFileName = fileName.endsWith('.png') ? fileName : `${fileName}.png`;

  const nativeResult = await tryNativeFileShare(blob, safeFileName, title, text);
  if (nativeResult === 'shared') {
    return {
      method: 'native-share',
      message: 'Receipt image shared on WhatsApp!'
    };
  }
  if (nativeResult === 'cancelled') {
    return {
      method: 'cancelled',
      message: 'Share cancelled.'
    };
  }

  // Fallback for desktop / browsers without navigator.share file support:
  // Auto-download receipt PNG + copy to clipboard best-effort + open wa.me chat directly
  await copyPngBlobToClipboard(blob).catch(() => false);
  const downloaded = await triggerBlobDownload(blob, safeFileName);
  const waUrl = buildWhatsAppTextUrl(phone, text);
  openSafeUrl(waUrl);

  return {
    method: 'download-fallback',
    message: downloaded
      ? 'Receipt image downloaded & WhatsApp chat opened — attach the image to send!'
      : 'WhatsApp chat opened with bill summary!'
  };
}

/**
 * Renders a target DOM card to a crisp HD PNG file and triggers an immediate download,
 * with WebView-safe fallback to native file share if download is restricted.
 */
export async function downloadElementAsPng({
  elementId,
  fileName,
  pixelRatio = 3,
  backgroundColor
}: {
  elementId: string;
  fileName: string;
  pixelRatio?: number;
  backgroundColor?: string;
}): Promise<void> {
  const blob = await renderElementToPngBlob({ elementId, pixelRatio, backgroundColor });
  const safeFileName = fileName.endsWith('.png') ? fileName : `${fileName}.png`;

  const downloaded = await triggerBlobDownload(blob, safeFileName);
  if (!downloaded) {
    const shared = await tryNativeFileShare(blob, safeFileName, safeFileName, '');
    if (shared === 'unsupported') {
      throw new Error('Could not save PNG image on this device.');
    }
  }
}

/**
 * Renders a target DOM card via html-to-image into a crisp compressed JPEG data URL
 * (maxWidth 1024px) ideal for reliable Google Apps Script / Google Drive archival.
 */
export async function captureElementAsCompressedJpeg({
  elementId,
  maxWidth = 1024,
  quality = 0.8,
  pixelRatio = 2,
  backgroundColor = '#F7F5F0'
}: {
  elementId: string;
  maxWidth?: number;
  quality?: number;
  pixelRatio?: number;
  backgroundColor?: string;
}): Promise<string> {
  const node = document.getElementById(elementId);
  if (!node) {
    throw new Error(`Template (${elementId}) was not found.`);
  }

  await waitForImagesLoaded(node);
  await new Promise((resolve) => window.setTimeout(resolve, 100));

  const blob = await toBlob(node, {
    pixelRatio,
    width: node.offsetWidth || undefined,
    height: node.offsetHeight || undefined,
    backgroundColor,
    cacheBust: true,
    skipAutoScale: true
  });

  if (!blob) {
    throw new Error('Could not render undertaking slip image.');
  }

  return new Promise<string>((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const natW = img.naturalWidth || img.width || 720;
        const natH = img.naturalHeight || img.height || 1000;
        let targetW = natW;
        let targetH = natH;
        if (targetW > maxWidth) {
          const scale = maxWidth / targetW;
          targetW = Math.max(1, Math.round(targetW * scale));
          targetH = Math.max(1, Math.round(targetH * scale));
        }
        const canvas = document.createElement('canvas');
        try {
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas context unavailable'));
            return;
          }
          ctx.fillStyle = backgroundColor;
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);
          resolve(canvas.toDataURL('image/jpeg', quality));
        } finally {
          canvas.width = 0;
          canvas.height = 0;
        }
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Failed to decode rendered slip image.'));
    };
    img.src = objectUrl;
  });
}

