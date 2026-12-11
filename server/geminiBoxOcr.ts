import { GoogleGenAI, type GenerateContentResponse } from '@google/genai';

export const GEMINI_BOX_OCR_MODEL = 'gemini-2.5-flash';

export const GEMINI_BOX_OCR_PROMPT =
  "This is a photo of a mobile tempered glass or display folder compatibility label (it may be rotated 90 or 180 degrees). Read all lines carefully regardless of orientation and extract ONLY the mobile phone model names separated by commas (e.g., REALME 5, C33, C30S, Y16, IQOO Z6, SAM A12). Remove 'FOR:', slashes '/', and any marketing text. Return ONLY the comma-separated list with no extra explanation.";

export interface GeminiBoxOcrPayload {
  imageBase64: string;
  mimeType?: string;
}

export interface GeminiBoxOcrResponse {
  text: string;
  model: string;
}

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const MAX_BASE64_LENGTH = 8 * 1024 * 1024; // ~6MB image

export async function extractModelsWithGeminiVision(
  payload: GeminiBoxOcrPayload,
  apiKey: string | undefined
): Promise<GeminiBoxOcrResponse> {
  const resolvedKey = (apiKey || process.env.GEMINI_API_KEY || '').trim();
  if (!resolvedKey) {
    const err = new Error('GEMINI_API_KEY is not configured on the server.');
    (err as any).statusCode = 503;
    (err as any).code = 'MISSING_API_KEY';
    throw err;
  }

  const rawBase64 = typeof payload?.imageBase64 === 'string' ? payload.imageBase64.trim() : '';
  if (!rawBase64 || rawBase64.length > MAX_BASE64_LENGTH) {
    const err = new Error('Invalid or oversized image payload.');
    (err as any).statusCode = 400;
    (err as any).code = 'INVALID_IMAGE';
    throw err;
  }

  // Strip optional data URL prefix if sent
  const cleanBase64 = rawBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
  const requestedMime = typeof payload.mimeType === 'string' ? payload.mimeType.toLowerCase().trim() : 'image/jpeg';
  const mimeType = ALLOWED_MIME_TYPES.has(requestedMime)
    ? requestedMime === 'image/jpg'
      ? 'image/jpeg'
      : requestedMime
    : 'image/jpeg';

  const ai = new GoogleGenAI({
    apiKey: resolvedKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build'
      }
    }
  });

  const imagePart = {
    inlineData: {
      mimeType,
      data: cleanBase64
    }
  };

  const textPart = {
    text: GEMINI_BOX_OCR_PROMPT
  };

  const response: GenerateContentResponse = await ai.models.generateContent({
    model: GEMINI_BOX_OCR_MODEL,
    contents: { parts: [imagePart, textPart] }
  });

  const rawText = (response.text ?? '').trim();
  return {
    text: rawText,
    model: GEMINI_BOX_OCR_MODEL
  };
}
