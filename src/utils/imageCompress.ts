/**
 * Client-side image compression for Owner Branding assets (Shop Logo & UPI QR).
 * Produces compact, scannable data URLs that fit reliably in Firestore and localStorage.
 */

export interface CompressBrandingOptions {
  maxDimension: number;
  maxChars: number;
  preserveTransparency?: boolean;
  initialQuality?: number;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read selected image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read selected image file.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
    img.src = src;
  });
}

export async function compressBrandingImage(
  file: File,
  options: CompressBrandingOptions
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please select a valid image file (PNG, JPG, or WebP).');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawDataUrl);

  const scale = Math.min(1, options.maxDimension / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const width = Math.max(1, Math.round((img.naturalWidth || options.maxDimension) * scale));
  const height = Math.max(1, Math.round((img.naturalHeight || options.maxDimension) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas compression is unavailable on this browser.');
  }

  // Try transparent PNG first for logos when requested
  if (options.preserveTransparency) {
    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, width, height);
    const pngDataUrl = canvas.toDataURL('image/png');
    if (pngDataUrl.length <= options.maxChars) {
      return pngDataUrl;
    }
  }

  // Render on crisp white background for QR scannability & compact JPEG encoding
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);

  let quality = options.initialQuality ?? 0.88;
  let jpegUrl = canvas.toDataURL('image/jpeg', quality);
  while (jpegUrl.length > options.maxChars && quality > 0.45) {
    quality = Math.max(0.45, Number((quality - 0.08).toFixed(2)));
    jpegUrl = canvas.toDataURL('image/jpeg', quality);
  }

  // If still oversized (e.g. ultra-dense photo), downscale once more cleanly
  if (jpegUrl.length > options.maxChars) {
    const shrinkCanvas = document.createElement('canvas');
    shrinkCanvas.width = Math.max(160, Math.round(width * 0.72));
    shrinkCanvas.height = Math.max(160, Math.round(height * 0.72));
    const sCtx = shrinkCanvas.getContext('2d');
    if (sCtx) {
      sCtx.fillStyle = '#ffffff';
      sCtx.fillRect(0, 0, shrinkCanvas.width, shrinkCanvas.height);
      sCtx.drawImage(canvas, 0, 0, shrinkCanvas.width, shrinkCanvas.height);
      jpegUrl = shrinkCanvas.toDataURL('image/jpeg', 0.72);
    }
  }

  if (jpegUrl.length > options.maxChars) {
    throw new Error('Image is still too large after compression. Please choose a simpler or cropped image.');
  }

  return jpegUrl;
}
