/**
 * Offline Box OCR & Smart Mobile Model Parser
 * Uses locally bundled tesseract.js worker, LSTM WASM core, and eng.traineddata.gz
 * under ./tesseract/ so it works 100% offline in mobile browsers and Capacitor Android APKs.
 */

export interface BoxOcrResult {
  rawText: string;
  models: string[];
  formatted: string;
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
  'note'
]);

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

  // Exact token match first
  const exact = tokens.find((t) => t.toLowerCase() === normalizedQuery);
  if (exact) return exact;

  // Substring match across individual tokens
  const sub = tokens.find((t) => t.toLowerCase().includes(normalizedQuery));
  if (sub) return sub;

  // Space/hyphen-insensitive match (e.g. "realme5" -> "Realme 5", "c30s" -> "C30 s")
  if (compactQuery.length >= 2) {
    const compact = tokens.find((t) =>
      t.toLowerCase().replace(/[\s\-_]+/g, '').includes(compactQuery)
    );
    if (compact) return compact;
  }

  return undefined;
}

/**
 * Smart Model Text Parser for OCR output from Tempered Glass & Display Folder boxes.
 * - Cleans noisy OCR symbols & special characters
 * - Splits by lines, slashes (/), commas (,), pipes (|), bullets, and semicolons
 * - Strips packaging noise words & junk tokens
 * - Deduplicates & formats cleanly with ", " (e.g., "Realme 5, C33, C30s, Y16")
 */
export function parseOcrModelText(rawText: string): string[] {
  if (!rawText || !rawText.trim()) return [];

  // Normalize common OCR separators & strip noisy punctuation while preserving alphanumeric, +, -, (), /
  const preNormalized = rawText
    .replace(/[•·▪●■◆◇★☆➤➢►→⇒\\|;]/g, '\n')
    .replace(/[“”"'`~@#$%^&*_={}\[\]<>?!]/g, ' ')
    .replace(/\r\n/g, '\n');

  const rawChunks = preNormalized.split(/[\n,/]+/);
  const seen = new Set<string>();
  const models: string[] = [];

  for (let chunk of rawChunks) {
    // Trim leading/trailing dashes, dots, colons, parens, whitespace
    chunk = chunk
      .replace(/^[\s\-–—.:()]+|[\s\-–—.:]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!chunk) continue;

    // Strip known packaging prefixes/suffixes (may need two passes for stacked labels like "11D Tempered Glass Realme 5")
    for (let pass = 0; pass < 2; pass++) {
      chunk = chunk
        .replace(PACKAGING_NOISE_PREFIX_RE, '')
        .replace(PACKAGING_NOISE_SUFFIX_RE, '')
        .replace(/^[\s\-–—.:()]+|[\s\-–—.:]+$/g, '')
        .trim();
    }

    if (!chunk) continue;

    // Reject too short (single char) or overly long sentences (> 42 chars)
    if (chunk.length < 2 || chunk.length > 42) continue;

    // Must contain at least one letter OR be a valid 2-3 digit model number preceded/followed by letter
    if (!/[a-zA-Z]/.test(chunk)) continue;

    // Reject pure noise/packaging words
    const lower = chunk.toLowerCase();
    if (PACKAGING_NOISE_EXACT.has(lower)) continue;

    // Reject glass dimension/spec tokens like "6.5 inch", "11D", "21D", "0.33mm"
    if (/^\d+(?:\.\d+)?\s*(?:d|h|mm|cm|in|inch|pcs|gm|g|ml)$/i.test(lower)) continue;

    // Reject barcode-like strings or random gibberish with too many consonants/no structure
    if (/^\d{5,}$/.test(lower.replace(/\s+/g, ''))) continue;

    // Reject single-letter + punctuation junk (e.g. "A-", "-B")
    const alphaNumOnly = chunk.replace(/[^a-zA-Z0-9]/g, '');
    if (alphaNumOnly.length < 2) continue;

    // Clean capitalization only if the token is all-lowercase short model code (e.g. "c30s" -> "C30s", "y16" -> "Y16")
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

/**
 * Downscales and boosts contrast on a mobile camera photo so offline WASM OCR
 * runs in ~1.5–3s with crisp readability on glossy tempered glass & folder boxes.
 */
async function preprocessBoxImage(file: File): Promise<Blob | File> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return file;

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      try {
        const MAX_DIM = 1400;
        let { width, height } = img;
        if (width > MAX_DIM || height > MAX_DIM) {
          const scale = MAX_DIM / Math.max(width, height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve(file);
          return;
        }

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        // High-contrast grayscale enhancement for printed model labels
        const imageData = ctx.getImageData(0, 0, width, height);
        const data = imageData.data;
        const contrast = 1.35;
        const intercept = 128 * (1 - contrast);

        for (let i = 0; i < data.length; i += 4) {
          const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          const boosted = Math.max(0, Math.min(255, gray * contrast + intercept));
          data[i] = boosted;
          data[i + 1] = boosted;
          data[i + 2] = boosted;
        }
        ctx.putImageData(imageData, 0, 0);

        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(objectUrl);
            resolve(blob || file);
          },
          'image/png',
          0.95
        );
      } catch {
        URL.revokeObjectURL(objectUrl);
        resolve(file);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };

    img.src = objectUrl;
  });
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
 * Runs 100% offline Tesseract.js OCR on a captured box image and returns parsed phone models.
 */
export async function scanBoxImageForModels(
  file: File,
  onProgress?: (pct: number, statusLabel: string) => void
): Promise<BoxOcrResult> {
  onProgress?.(5, 'Preparing photo...');
  const processedImage = await preprocessBoxImage(file);

  onProgress?.(15, 'Loading offline OCR...');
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
        onProgress(Math.min(98, Math.max(30, Math.round(30 + p * 68))), 'Reading box models...');
      } else if (msg.status) {
        onProgress(Math.min(29, Math.max(15, Math.round(15 + p * 14))), 'Initializing OCR...');
      }
    }
  });

  try {
    const result = await worker.recognize(processedImage);
    const rawText = result?.data?.text || '';
    const models = parseOcrModelText(rawText);
    onProgress?.(100, 'Done');
    return {
      rawText,
      models,
      formatted: models.join(', ')
    };
  } finally {
    await worker.terminate().catch(() => {});
  }
}
