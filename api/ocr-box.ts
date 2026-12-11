import { extractModelsWithGeminiVision } from '../server/geminiBoxOcr.ts';

export default async function handler(req: any, res: any) {
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method Not Allowed', code: 'METHOD_NOT_ALLOWED' });
    return;
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const result = await extractModelsWithGeminiVision(
      {
        imageBase64: body.imageBase64,
        mimeType: body.mimeType
      },
      process.env.GEMINI_API_KEY
    );

    res.status(200).json({
      text: result.text,
      model: result.model,
      source: 'gemini'
    });
  } catch (err: any) {
    const statusCode = Number(err?.statusCode || err?.status) || 500;
    const message = err?.message || 'Gemini Vision OCR request failed.';
    res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 500).json({
      error: message,
      code: err?.code || 'GEMINI_OCR_ERROR'
    });
  }
}
