import { GoogleGenAI, Type, type GenerateContentResponse } from '@google/genai';

export const GEMINI_MARKETING_MODEL = 'gemini-2.5-flash';

export interface GeminiMarketingPayload {
  offerIdea: string;
  shopName?: string;
  address?: string;
  phone?: string;
  instagramHandle?: string;
}

export interface GeminiMarketingResult {
  badgeText: string;
  headline: string;
  subheadline: string;
  highlights: string[];
  whatsappMessage: string;
  model: string;
}

export async function generateMarketingOfferWithGemini(
  payload: GeminiMarketingPayload,
  apiKey: string | undefined
): Promise<GeminiMarketingResult> {
  const resolvedKey = (apiKey || process.env.GEMINI_API_KEY || '').trim();
  if (!resolvedKey) {
    const err = new Error('GEMINI_API_KEY is not configured on the server.');
    (err as any).statusCode = 503;
    (err as any).code = 'MISSING_API_KEY';
    throw err;
  }

  const offerIdea = typeof payload?.offerIdea === 'string' ? payload.offerIdea.trim().slice(0, 300) : '';
  if (!offerIdea || offerIdea.length < 3) {
    const err = new Error('Please enter a short offer idea first.');
    (err as any).statusCode = 400;
    (err as any).code = 'INVALID_OFFER_IDEA';
    throw err;
  }

  const shopName = (payload.shopName || 'SHIVAJI MOBILE').trim().slice(0, 120);
  const address = (payload.address || 'Chhatarpur Chowk, Main Road, Bagdona').trim().slice(0, 240);
  const phone = (payload.phone || '9926557638, 8602574148').trim().slice(0, 60);
  const instagramHandle = (payload.instagramHandle || '').trim().slice(0, 80);

  const ai = new GoogleGenAI({
    apiKey: resolvedKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build'
      }
    }
  });

  const prompt = `You are a marketing copywriter for an Indian mobile phone sales, accessories & repair shop called "${shopName}".
Shop Address: ${address}
Shop Phone: ${phone}${instagramHandle ? `\nInstagram: ${instagramHandle}` : ''}

The shop owner wants to promote this offer:
"${offerIdea}"

Generate a catchy, trustworthy, high-converting Hinglish (Hindi written in English script + simple English) WhatsApp promotional message AND poster copy.
Rules:
- Never invent fake prices if the owner did not mention exact prices (if the owner gave prices, include them accurately!).
- Keep the tone friendly, energetic, and natural for local Indian mobile shop customers.
- Include shop name, address, and contact number cleanly inside whatsappMessage.
- Return valid JSON matching the schema.`;

  const response: GenerateContentResponse = await ai.models.generateContent({
    model: GEMINI_MARKETING_MODEL,
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          badgeText: {
            type: Type.STRING,
            description: 'Short uppercase ribbon tag for poster top (max 24 chars, e.g. LIMITED TIME OFFER)'
          },
          headline: {
            type: Type.STRING,
            description: 'Punchy poster headline (max 56 chars, clear and bold)'
          },
          subheadline: {
            type: Type.STRING,
            description: 'Short catchy Hinglish subheadline (max 90 chars)'
          },
          highlights: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '3 to 4 crisp bullet points (each max 55 chars) summarizing the offer benefits'
          },
          whatsappMessage: {
            type: Type.STRING,
            description: 'Ready-to-forward Hinglish WhatsApp promo message with WhatsApp *bold* formatting, emojis, shop address, and contact number'
          }
        },
        required: ['badgeText', 'headline', 'subheadline', 'highlights', 'whatsappMessage']
      }
    }
  });

  const rawText = (response.text || '').trim();
  let parsed: any = null;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      parsed = JSON.parse(jsonMatch[0]);
    }
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Could not parse generated offer from Gemini.');
  }

  const highlights = Array.isArray(parsed.highlights)
    ? parsed.highlights
        .map((item: unknown) => String(item || '').trim())
        .filter(Boolean)
        .slice(0, 4)
    : [];

  return {
    badgeText: String(parsed.badgeText || 'SPECIAL OFFER').trim().slice(0, 32),
    headline: String(parsed.headline || offerIdea).trim().slice(0, 90),
    subheadline: String(parsed.subheadline || 'Best quality mobile parts & accessories at genuine prices!').trim().slice(0, 140),
    highlights:
      highlights.length > 0
        ? highlights
        : ['Genuine Quality & Fast Fitting', 'Best Local Price Guarantee', 'Visit Today at Our Store'],
    whatsappMessage: String(parsed.whatsappMessage || '').trim(),
    model: GEMINI_MARKETING_MODEL
  };
}
