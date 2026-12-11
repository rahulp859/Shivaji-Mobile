/**
 * Smart Box OCR & Mobile Model Scanner
 * - Primary Scanner: Server-side Gemini Vision (`gemini-2.5-flash` via /api/ocr-box)
 *   which reads rotated (90°/180°/270°), vertical, and dark holographic box labels accurately.
 * - Offline Fallback: Manual Rotate 90° + high-contrast grayscale canvas preprocessing
 *   with locally bundled tesseract.js under ./tesseract/ and strict anti-gibberish filtering.
 */

export type BoxOcrSource = 'gemini' | 'offline';

export interface BoxOcrResult {
  rawText: string;
  models: string[];
  formatted: string;
  source: BoxOcrSource;
  confidence?: number;
}

export const UNREADABLE_OCR_MESSAGE =
  'Could not read clearly — please rotate or retake photo';

export class BoxOcrUnreadableError extends Error {
  readonly code: string;
  constructor(message: string = UNREADABLE_OCR_MESSAGE, code: string = 'UNREADABLE_OCR') {
    super(message);
    this.name = 'BoxOcrUnreadableError';
    this.code = code;
  }
}

export class GeminiOcrUnavailableError extends Error {
  readonly code: string;
  readonly statusCode?: number;
  constructor(message: string, code: string = 'GEMINI_UNAVAILABLE', statusCode?: number) {
    super(message);
    this.name = 'GeminiOcrUnavailableError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

const PACKAGING_NOISE_EXACT = new Set([
  'tempered',
  'glass',
  'tempered glass',
  'screen protector',
  'protector',
  'screen guard',
  'guard',
  'full glue',
  'full cover',
  'full screen',
  'edge to edge',
  'super d',
  'superd',
  'super',
  'matte',
  'privacy',
  'anti spy',
  'antispy',
  'clear',
  'transparent',
  'glossy',
  'ceramic',
  'hydrogel',
  'uv glass',
  'uv',
  'og',
  'incell',
  'amoled',
  'oled',
  'tft',
  'lcd',
  'display',
  'touch',
  'combo',
  'folder',
  'back cover',
  'silicone',
  'case',
  'cover',
  'mobile',
  'phone',
  'universal',
  'compatible',
  'compatible with',
  'compatible models',
  'models',
  'model',
  'for',
  'fits',
  'fit',
  'new',
  'new model',
  'all',
  'premium',
  'original',
  'quality',
  'high quality',
  'best quality',
  'made in china',
  'made in india',
  'china',
  'india',
  'mrp',
  'qty',
  'pcs',
  'piece',
  'pieces',
  'box',
  'pack',
  'black',
  'white',
  'gold',
  'blue',
  'green',
  'red',
  'hd',
  'hd+',
  'fhd',
  'fhd+',
  '4k',
  '9h',
  '10d',
  '11d',
  '12d',
  '18d',
  '21d',
  '6d',
  '5d',
  '3d',
  '2.5d',
  '25d',
  '0.3mm',
  '0.33mm',
  '0.26mm',
  'mm',
  'cm',
  'inch',
  '5g',
  '4g',
  'lte',
  'pro',
  'plus',
  'max',
  'mini',
  'ultra',
  'lite',
  'neo',
  'prime',
  'power',
  'play',
  'smart',
  'note',
  'none',
  'null',
  'n/a',
  'na'
]);

const KNOWN_PHONE_BRAND_RE =
  /\b(?:sam(?:sung)?|galaxy|redmi|mi|xiaomi|poco|realme|narzo|oppo|vivo|iqoo|oneplus|1\+|iphone|apple|moto(?:rola)?|nokia|tecno|infinix|itel|lava|micromax|honor|huawei|nothing|pixel|google|asus|rog|lenovo|sony|lg|spark|camon|pova|hot|smart|pop|zero|gt|nord|reno|find|f\d+|a\d+|m\d+|s\d+|y\d+|v\d+|t\d+|c\d+|k\d+|z\d+|x\d+|g\d+|e\d+|note\s*\d+)\b/i;

const PACKAGING_NOISE_PREFIX_RE =
  /^(?:for|fits|model|models|compatible(?:\s+with)?|suitable\s+for|tempered\s+glass|screen\s+protector|full\s+glue|super\s*d|11d|21d|6d|9h|lcd|display|folder|combo)\s*[:\-–—]?\s*/i;

const PACKAGING_NOISE_SUFFIX_RE =
  /\s*(?:tempered\s+glass|screen\s+protector|full\s+glue|super\s*d|11d|21d|6d|9h|lcd\s+combo|display\s+combo|folder|combo|glass|guard|pcs|qty)\s*$/i;

/**
 * Splits any raw model string (comma-, slash-, pipe-, semicolon-, or newline-separated)
 * and optional array into clean, deduplicated model tokens.
 */
export function splitModelTokens(rawText?: string, compatArr?: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  const pushToken = (item: string) => {
    const cleaned = item.replace(/\s+/g, ' ').trim();
    if (!cleaned) return;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(cleaned);
    }
  };

  if (rawText) {
    rawText.split(/[,/;\n|•·]+/).forEach(pushToken);
  }
  if (Array.isArray(compatArr)) {
    compatArr.forEach((entry) => {
      if (typeof entry === 'string') {
        entry.split(/[,/;\n|•·]+/).forEach(pushToken);
      }
    });
  }

  return result;
}

/**
 * Checks whether a Universal Search query matches any comma- or slash-separated model
 * case-insensitively (including compact matching like "c30s" or "y16").
 */
export function findMatchingUniversalModel(
  query: string,
  compatibleModels?: string,
  compatibility?: string[]
): string | undefined {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return undefined;
  const compactQuery = normalizedQuery.replace(/[\s\-_]+/g, '');

  const tokens = splitModelTokens(compatibleModels, compatibility);

  const exact = tokens.find((t) => t.toLowerCase() === normalizedQuery);
  if (exact) return exact;

  const sub = tokens.find((t) => t.toLowerCase().includes(normalizedQuery));
  if (sub) return sub;

  if (compactQuery.length >= 2) {
    const compact = tokens.find((t) =>
      t.toLowerCase().replace(/[\s\-_]+/g, '').includes(compactQuery)
    );
    if (compact) return compact;
  }

  return undefined;
}

/**
 * Validates that a candidate token looks like an actual phone model name/code
 * rather than garbled OCR noise (e.g., "ll|l1", "xqzw", "mrmrn", "e1!@").
 */
function isLikelyValidPhoneModel(token: string, strict: boolean): boolean {
  const trimmed = token.trim();
  if (trimmed.length < 2 || trimmed.length > 40) return false;

  const lower = trimmed.toLowerCase();
  if (PACKAGING_NOISE_EXACT.has(lower)) return false;

  // Reject pure glass specs like "11D", "21D", "0.33mm", "6.5 inch"
  if (/^\d+(?:\.\d+)?\s*(?:d|h|mm|cm|in|inch|pcs|gm|g|ml)$/i.test(lower)) return false;

  // Reject long numeric barcodes (5+ digits only)
  if (/^\d{5,}$/.test(lower.replace(/\s+/g, ''))) return false;

  // Must have at least one ASCII letter
  if (!/[a-zA-Z]/.test(trimmed)) return false;

  // Reject tokens with weird non-model symbols
  if (/[^a-zA-Z0-9\s+\-().]/.test(trimmed)) return false;

  // Reject excessive repeated characters like "IIII" or "llll" or "0000"
  if (/(.)\1{3,}/i.test(trimmed)) return false;

  // Reject tokens with too many words (usually a sentence or error message)
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length > 5) return false;

  const compact = trimmed.replace(/[^a-zA-Z0-9]/g, '');
  if (compact.length < 2) return false;

  // For strict (offline Tesseract) mode, require a real phone model pattern:
  // Either contains a digit (e.g., "C33", "Y16", "A12", "Note 12", "5G", "Realme 5")
  // OR matches a recognized phone brand/series name.
  if (strict) {
    const hasDigit = /\d/.test(compact);
    const hasKnownBrand = KNOWN_PHONE_BRAND_RE.test(trimmed);

    if (!hasDigit && !hasKnownBrand) return false;

    // Reject single-char + gibberish symbol soup or consonant-only long gibberish without digits
    if (!hasDigit && /^[bcdfghjklmnpqrstvwxyz]{4,}$/i.test(compact)) return false;

    // Reject short noisy 2-char combos that aren't valid phone series codes (valid: A1, M2, Y1, C3, S8, F5, K1, V5, X2, Z1, G4, E7, R9, T1, N5, P2)
    if (compact.length === 2 && !/^[acdefgkmnprstvxyz]\d$/i.test(compact)) return false;

    // Reject tokens with > 45% non-alphanumeric chars
    const nonAlphaNum = trimmed.length - compact.length;
    if (nonAlphaNum / trimmed.length > 0.45) return false;
  }

  return true;
}

/**
 * Smart Model Text Parser for OCR output from Tempered Glass & Display Folder boxes.
 */
export function parseOcrModelText(rawText: string, strict: boolean = false): string[] {
  if (!rawText || !rawText.trim()) return [];

  // Strip markdown fences or leading explanations if any
  const withoutFences = rawText
    .replace(/```[a-z]*\n?/gi, '')
    .replace(/```/g, '')
    .trim();

  // Reject refusal/apology sentences from AI or empty responses
  if (
    /^(?:sorry|i cannot|i could not|unable to|no (?:phone )?models|there are no)/i.test(
      withoutFences
    )
  ) {
    return [];
  }

  const preNormalized = withoutFences
    .replace(/[•·▪●■◆◇★☆➤➢►→⇒\\|;]/g, '\n')
    .replace(/[“”"'`~@#$%^&*_={}\[\]<>?!]/g, ' ')
    .replace(/\r\n/g, '\n');

  const rawChunks = preNormalized.split(/[\n,/]+/);
  const seen = new Set<string>();
  const models: string[] = [];

  for (let chunk of rawChunks) {
    chunk = chunk
      .replace(/^[\s\-–—.:()]+|[\s\-–—.:]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!chunk) continue;

    for (let pass = 0; pass < 2; pass++) {
      chunk = chunk
        .replace(PACKAGING_NOISE_PREFIX_RE, '')
        .replace(PACKAGING_NOISE_SUFFIX_RE, '')
        .replace(/^[\s\-–—.:()]+|[\s\-–—.:]+$/g, '')
        .trim();
    }

    if (!chunk) continue;
    if (!isLikelyValidPhoneModel(chunk, strict)) continue;

    let formatted = chunk;
    if (/^[a-z]\d+[a-z]?$/i.test(chunk) && chunk === chunk.toLowerCase()) {
      formatted = chunk.charAt(0).toUpperCase() + chunk.slice(1);
    }

    const dedupeKey = formatted.toLowerCase().replace(/\s+/g, ' ');
    if (!seen.has(dedupeKey)) {
      seen.add(dedupeKey);
      models.push(formatted);
    }
  }

  return models;
}

/**
 * Appends newly detected models to an existing comma-separated models string without duplicates.
 */
export function appendModelsToText(existingText: string, newModels: string[]): string {
  const merged = splitModelTokens(existingText, newModels);
  return merged.join(', ');
}

function loadImageFromFile(file: File): Promise<{ img: HTMLImageElement; objectUrl: string }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, objectUrl });
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not decode selected photo.'));
    };
    img.src = objectUrl;
  });
}

function renderRotatedCanvas(
  img: HTMLImageElement,
  maxDim: number,
  rotationDeg: number
): HTMLCanvasElement {
  const normalizedRot = ((rotationDeg % 360) + 360) % 360;
  const isQuarterTurn = normalizedRot === 90 || normalizedRot === 270;

  let srcW = img.naturalWidth || img.width;
  let srcH = img.naturalHeight || img.height;
  if (srcW > maxDim || srcH > maxDim) {
    const scale = maxDim / Math.max(srcW, srcH);
    srcW = Math.max(1, Math.round(srcW * scale));
    srcH = Math.max(1, Math.round(srcH * scale));
  }

  const canvas = document.createElement('canvas');
  canvas.width = isQuarterTurn ? srcH : srcW;
  canvas.height = isQuarterTurn ? srcW : srcH;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((normalizedRot * Math.PI) / 180);
  ctx.drawImage(img, -srcW / 2, -srcH / 2, srcW, srcH);
  ctx.restore();

  return canvas;
}

/**
 * Generates a lightweight rotated JPEG preview thumbnail for the Rotate 90° preview modal.
 */
export async function createBoxPreviewDataUrl(
  file: File,
  rotationDeg: number = 0
): Promise<string> {
  const { img, objectUrl } = await loadImageFromFile(file);
  let canvas: HTMLCanvasElement | null = null;
  try {
    canvas = renderRotatedCanvas(img, 720, rotationDeg);
    return canvas.toDataURL('image/jpeg', 0.8);
  } finally {
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Resizes photo to max 1280px, applies optional rotation, and exports JPEG 0.85 for Gemini Vision.
 */
async function prepareBoxImageForGemini(
  file: File,
  rotationDeg: number = 0
): Promise<{ base64: string; mimeType: string }> {
  const { img, objectUrl } = await loadImageFromFile(file);
  let canvas: HTMLCanvasElement | null = null;
  try {
    canvas = renderRotatedCanvas(img, 1280, rotationDeg);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    const base64 = dataUrl.replace(/^data:image\/jpeg;base64,/, '');
    return { base64, mimeType: 'image/jpeg' };
  } finally {
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Rotates photo upright, resizes to max 1400px, and applies high-contrast grayscale
 * preprocessing (auto-inverting dark holographic labels to crisp black-on-white) for offline Tesseract.
 */
async function prepareBoxImageForOfflineOcr(
  file: File,
  rotationDeg: number = 0
): Promise<Blob> {
  const { img, objectUrl } = await loadImageFromFile(file);
  let canvas: HTMLCanvasElement | null = null;
  try {
    canvas = renderRotatedCanvas(img, 1400, rotationDeg);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      return await new Promise<Blob>((resolve, reject) =>
        canvas!.toBlob((b) => (b ? resolve(b) : reject(new Error('Canvas export failed'))), 'image/png')
      );
    }

    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = imageData.data;

    // First pass: grayscale + compute mean luminance to detect dark/holographic boxes
    let lumSum = 0;
    const pixelCount = data.length / 4;
    const grays = new Uint8Array(pixelCount);
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const gray = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
      grays[p] = gray;
      lumSum += gray;
    }

    const meanLum = pixelCount > 0 ? lumSum / pixelCount : 128;
    const invertDarkBackground = meanLum < 110;

    // Second pass: high-contrast stretch for sharp printed/sticker text
    const contrast = 1.65;
    const intercept = 128 * (1 - contrast);
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const baseGray = invertDarkBackground ? 255 - grays[p] : grays[p];
      const boosted = Math.max(0, Math.min(255, Math.round(baseGray * contrast + intercept)));
      data[i] = boosted;
      data[i + 1] = boosted;
      data[i + 2] = boosted;
      data[i + 3] = 255;
    }

    ctx.putImageData(imageData, 0, 0);

    return await new Promise<Blob>((resolve, reject) => {
      canvas!.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Failed to preprocess image for offline OCR.'));
        },
        'image/png',
        0.95
      );
    });
  } finally {
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    URL.revokeObjectURL(objectUrl);
  }
}

function resolveApiOcrUrl(): string {
  if (typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null') {
    return `${window.location.origin}/api/ocr-box`;
  }
  return '/api/ocr-box';
}

function resolveLocalTesseractPaths() {
  const baseHref =
    typeof window !== 'undefined' && window.location?.href
      ? window.location.href
      : 'http://localhost/';
  return {
    workerPath: new URL('./tesseract/worker.min.js', baseHref).href,
    corePath: new URL('./tesseract/tesseract-core-lstm.wasm.js', baseHref).href,
    langPath: new URL('./tesseract/lang-data', baseHref).href
  };
}

/**
 * Primary Scanner: Calls server-side Gemini Vision (`gemini-2.5-flash`) with a
 * max-1280px JPEG 0.85 photo. Handles rotated (90°/180°/270°), vertical, and dark holographic labels.
 */
export async function scanBoxWithGeminiVision(
  file: File,
  rotationDeg: number = 0,
  onProgress?: (pct: number, statusLabel: string) => void
): Promise<BoxOcrResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new GeminiOcrUnavailableError('Device is offline.', 'OFFLINE');
  }

  onProgress?.(15, 'Optimizing photo...');
  const { base64, mimeType } = await prepareBoxImageForGemini(file, rotationDeg);

  onProgress?.(45, 'Reading label with AI Vision...');
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 22000);

  let response: Response;
  try {
    response = await fetch(resolveApiOcrUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageBase64: base64, mimeType }),
      signal: controller.signal
    });
  } catch (err: any) {
    window.clearTimeout(timeoutId);
    throw new GeminiOcrUnavailableError(
      err?.name === 'AbortError' ? 'AI Vision timed out.' : 'Network unavailable.',
      'NETWORK_ERROR'
    );
  }
  window.clearTimeout(timeoutId);

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new GeminiOcrUnavailableError(
      'AI Vision endpoint is unavailable in this environment.',
      'ENDPOINT_UNAVAILABLE',
      response.status
    );
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new GeminiOcrUnavailableError(
      data?.error || 'AI Vision service temporarily unavailable.',
      data?.code || 'API_ERROR',
      response.status
    );
  }

  onProgress?.(85, 'Formatting models...');
  const rawText = typeof data?.text === 'string' ? data.text.trim() : '';
  const models = parseOcrModelText(rawText, false);

  if (models.length === 0) {
    throw new BoxOcrUnreadableError(UNREADABLE_OCR_MESSAGE);
  }

  onProgress?.(100, 'Done');
  return {
    rawText,
    models,
    formatted: models.join(', '),
    source: 'gemini',
    confidence: 98
  };
}

/**
 * Evaluates raw offline Tesseract output for garbled characters before trusting tokens.
 */
function hasExcessiveGibberish(rawText: string): boolean {
  const nonSpace = rawText.replace(/\s+/g, '');
  if (nonSpace.length < 2) return true;
  const validChars = nonSpace.replace(/[^a-zA-Z0-9,./+\-()]/g, '').length;
  const junkRatio = 1 - validChars / nonSpace.length;
  return junkRatio > 0.38;
}

/**
 * Offline Fallback Scanner: Runs high-contrast grayscale preprocessing + local tesseract.js
 * with strict confidence & gibberish rejection so junk text is NEVER dumped into input boxes.
 */
export async function scanBoxWithOfflineOcr(
  file: File,
  rotationDeg: number = 0,
  onProgress?: (pct: number, statusLabel: string) => void
): Promise<BoxOcrResult> {
  onProgress?.(8, 'Enhancing contrast...');
  const processedImage = await prepareBoxImageForOfflineOcr(file, rotationDeg);

  onProgress?.(18, 'Loading offline OCR...');
  const { createWorker, OEM } = await import('tesseract.js');
  const { workerPath, corePath, langPath } = resolveLocalTesseractPaths();

  const worker = await createWorker('eng', OEM.LSTM_ONLY, {
    workerPath,
    corePath,
    langPath,
    workerBlobURL: false,
    cacheMethod: 'none',
    gzip: true,
    logger: (msg: { status?: string; progress?: number }) => {
      if (!onProgress) return;
      const p = typeof msg.progress === 'number' ? msg.progress : 0;
      if (msg.status === 'recognizing text') {
        onProgress(Math.min(96, Math.max(30, Math.round(30 + p * 66))), 'Reading box offline...');
      } else if (msg.status) {
        onProgress(Math.min(29, Math.max(18, Math.round(18 + p * 11))), 'Initializing offline OCR...');
      }
    }
  });

  try {
    const result = await worker.recognize(processedImage);
    const rawText = result?.data?.text || '';
    const confidence = typeof result?.data?.confidence === 'number' ? result.data.confidence : 0;

    // Strict anti-gibberish guard: reject low-confidence or noisy garbled reads
    if (confidence < 36 || hasExcessiveGibberish(rawText)) {
      throw new BoxOcrUnreadableError(UNREADABLE_OCR_MESSAGE);
    }

    const models = parseOcrModelText(rawText, true);

    // If confidence is mediocre (36-52) and only 1 weak non-brand token came back, reject as unreadable
    if (
      models.length === 0 ||
      (confidence < 48 && models.length === 1 && !KNOWN_PHONE_BRAND_RE.test(models[0]))
    ) {
      throw new BoxOcrUnreadableError(UNREADABLE_OCR_MESSAGE);
    }

    onProgress?.(100, 'Done');
    return {
      rawText,
      models,
      formatted: models.join(', '),
      source: 'offline',
      confidence: Math.round(confidence)
    };
  } finally {
    await worker.terminate().catch(() => {});
  }
}

/**
 * Smart combined entry point: tries Gemini Vision first when online, otherwise runs offline OCR.
 */
export async function scanBoxImageForModels(
  file: File,
  onProgress?: (pct: number, statusLabel: string) => void,
  rotationDeg: number = 0
): Promise<BoxOcrResult> {
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  if (isOnline) {
    try {
      return await scanBoxWithGeminiVision(file, rotationDeg, onProgress);
    } catch (err) {
      if (err instanceof BoxOcrUnreadableError) {
        throw err;
      }
      // Fall back cleanly to offline OCR when API/network is unreachable
    }
  }
  return await scanBoxWithOfflineOcr(file, rotationDeg, onProgress);
}
