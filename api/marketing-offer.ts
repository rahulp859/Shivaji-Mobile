import { generateMarketingOfferWithGemini } from '../server/geminiMarketing.ts';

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
    const result = await generateMarketingOfferWithGemini(
      {
        offerIdea: body.offerIdea,
        shopName: body.shopName,
        address: body.address,
        phone: body.phone,
        instagramHandle: body.instagramHandle
      },
      process.env.GEMINI_API_KEY
    );

    res.status(200).json(result);
  } catch (err: any) {
    const statusCode = Number(err?.statusCode || err?.status) || 500;
    res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 500).json({
      error: err?.message || 'AI offer generation failed.',
      code: err?.code || 'GEMINI_MARKETING_ERROR'
    });
  }
}
