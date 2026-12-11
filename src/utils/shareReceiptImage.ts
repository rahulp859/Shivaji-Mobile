import { toBlob } from 'html-to-image';
import { openSafeUrl } from '../components/AppDialogProvider';
import { sanitizeWhatsAppText } from './security';

/**
 * Formats an Indian or international phone number cleanly for WhatsApp wa.me links.
 * 10-digit numbers automatically get the `91` country code prefix.
 */
export function formatPhoneForWhatsApp(rawPhone?: string): string {
  const digits = (rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  if (digits.length >= 12 && digits.startsWith('91')) return digits;
  return digits;
}

/**
 * Builds a clean WhatsApp text share URL (`https://wa.me/91<phone>?text=...`).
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
}

export interface ShareImageResult {
  method: 'native-share' | 'download-fallback' | 'cancelled';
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

/**
 * Renders a target receipt or promotional poster DOM node using `html-to-image` (`toBlob`)
 * into a crisp PNG `File` and shares it directly via `navigator.share({ files: [file], text })`
 * on mobile browsers / Capacitor Android APKs, falling back to automatic PNG download +
 * `wa.me` on desktop browsers.
 */
export async function shareElementAsWhatsAppImage({
  elementId,
  fileName,
  phone,
  text = '',
  title = 'Shivaji Mobile Receipt',
  pixelRatio = 3,
  backgroundColor
}: ShareImageOptions): Promise<ShareImageResult> {
  const node = document.getElementById(elementId);
  if (!node) {
    throw new Error(`Receipt template (${elementId}) was not found.`);
  }

  await waitForImagesLoaded(node);
  // Small frame delay so freshly mounted images & fonts settle
  await new Promise((resolve) => window.setTimeout(resolve, 80));

  const computedBg =
    backgroundColor ||
    node.style.backgroundColor ||
    window.getComputedStyle(node).backgroundColor ||
    '#F7F5F0';
  const captureWidth = node.offsetWidth || undefined;
  const captureHeight = node.offsetHeight || undefined;

  const blob = await toBlob(node, {
    pixelRatio,
    width: captureWidth,
    height: captureHeight,
    backgroundColor: computedBg,
    cacheBust: true,
    skipAutoScale: true
  });

  if (!blob) {
    throw new Error('Could not render receipt PNG image.');
  }

  const safeFileName = fileName.endsWith('.png') ? fileName : `${fileName}.png`;
  const file = new File([blob], safeFileName, { type: 'image/png' });

  // 1. Mobile browsers & Capacitor Android APK native file share sheet
  const nav = navigator as Navigator & {
    canShare?: (data?: ShareData) => boolean;
  };
  if (typeof nav.share === 'function') {
    const canShareFiles =
      typeof nav.canShare === 'function' ? nav.canShare({ files: [file] }) : false;

    if (canShareFiles) {
      try {
        await nav.share({
          files: [file],
          title: sanitizeWhatsAppText(title, 160),
          text: text ? sanitizeWhatsAppText(text, 3500) : undefined
        });
        return {
          method: 'native-share',
          message: 'Receipt image shared successfully!'
        };
      } catch (err: any) {
        if (err?.name === 'AbortError') {
          return {
            method: 'cancelled',
            message: 'Share cancelled.'
          };
        }
        // Fall through to desktop/fallback download + WhatsApp launch
      }
    }
  }

  // 2. Desktop / Unsupported WebView fallback: copy to clipboard (best-effort) + PNG download + wa.me
  let copiedToClipboard = false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.write === 'function' && typeof ClipboardItem !== 'undefined') {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      copiedToClipboard = true;
    }
  } catch {
    copiedToClipboard = false;
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = safeFileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 4000);
  }

  const waUrl = buildWhatsAppTextUrl(phone, text);
  openSafeUrl(waUrl);

  return {
    method: 'download-fallback',
    message: copiedToClipboard
      ? 'PNG receipt downloaded & copied! Paste (Ctrl+V) or attach in WhatsApp.'
      : 'PNG receipt downloaded! Attach the saved PNG image in WhatsApp chat.'
  };
}

/**
 * Renders a target DOM card to a crisp HD PNG file and triggers an immediate download.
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
  const node = document.getElementById(elementId);
  if (!node) {
    throw new Error(`Template (${elementId}) was not found.`);
  }

  await waitForImagesLoaded(node);
  await new Promise((resolve) => window.setTimeout(resolve, 80));

  const computedBg =
    backgroundColor ||
    node.style.backgroundColor ||
    window.getComputedStyle(node).backgroundColor ||
    '#F7F5F0';

  const blob = await toBlob(node, {
    pixelRatio,
    width: node.offsetWidth || undefined,
    height: node.offsetHeight || undefined,
    backgroundColor: computedBg,
    cacheBust: true,
    skipAutoScale: true
  });

  if (!blob) {
    throw new Error('Could not generate PNG image.');
  }

  const safeFileName = fileName.endsWith('.png') ? fileName : `${fileName}.png`;
  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = safeFileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 4000);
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

