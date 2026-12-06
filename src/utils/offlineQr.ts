import QRCode from 'qrcode';

/**
 * Builds a standard NPCI UPI payment URI for QR code scanning.
 */
export function buildUpiPaymentUri(upiId: string, shopName: string, amount?: number): string {
  const cleanUpi = upiId.trim();
  if (!cleanUpi) return '';
  const cleanName = (shopName || 'Shop').trim();
  const params = new URLSearchParams({
    pa: cleanUpi,
    pn: cleanName,
    cu: 'INR'
  });
  if (typeof amount === 'number' && Number.isFinite(amount) && amount > 0) {
    params.set('am', String(Math.round(amount * 100) / 100));
  }
  return `upi://pay?${params.toString()}`;
}

/**
 * Generates a PNG data URL for a UPI payment QR code 100% offline (zero external API calls).
 */
export async function generateUpiQrDataUrl(
  upiId: string,
  shopName: string,
  amount?: number,
  width = 160
): Promise<string> {
  const uri = buildUpiPaymentUri(upiId, shopName, amount);
  if (!uri) return '';
  try {
    return await QRCode.toDataURL(uri, {
      width,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#000000',
        light: '#FFFFFF'
      }
    });
  } catch (err) {
    console.warn('Offline QR generation failed:', err);
    return '';
  }
}
