import { ShopProfile, DEFAULT_SHOP_PROFILE } from '../types';

export type ReceiptLanguage = 'en' | 'hi';

export interface SaleReceiptTextItem {
  productName: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  warrantyMonths?: number;
  warrantyExpiry?: string;
}

export interface SaleReceiptTextPayload {
  id: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  paymentMode: string;
  paidAmount?: number;
  paidMode?: string;
  balanceDue?: number;
  customerName: string;
  customerPhone?: string;
  date: string;
  notes?: string;
  items?: SaleReceiptTextItem[];
  warrantyExpiry?: string;
  warrantyMonths?: number;
}

const LINE = '━━━━━━━━━━━━━━━━━━━━';
const DEFAULT_BAGDONA_EN = 'chhatarpur chowk, main road bagdona, apna kirana store ke samne';
const DEFAULT_BAGDONA_HI = 'छतरपुर चौक, मेन रोड बगडोना, अपना किराना स्टोर के सामने';

export function buildSaleWhatsAppReceipt(
  receipt: SaleReceiptTextPayload,
  shopProfile: ShopProfile,
  lang: ReceiptLanguage = 'en'
): string {
  const shopName = (shopProfile.shopName || DEFAULT_SHOP_PROFILE.shopName).trim().toUpperCase();
  const rawAddress = (shopProfile.address || DEFAULT_SHOP_PROFILE.address || '').trim();
  const displayAddress =
    lang === 'hi' && rawAddress.toLowerCase() === DEFAULT_BAGDONA_EN
      ? DEFAULT_BAGDONA_HI
      : rawAddress;
  const phone = (shopProfile.phone || DEFAULT_SHOP_PROFILE.phone || '').trim();
  const rawHandle = (shopProfile.instagramHandle || DEFAULT_SHOP_PROFILE.instagramHandle || '').trim();
  const instaHandle = rawHandle
    ? rawHandle.startsWith('@')
      ? rawHandle
      : `@${rawHandle}`
    : '';
  const instaUrl = (shopProfile.instagramUrl || DEFAULT_SHOP_PROFILE.instagramUrl || '').trim();
  const upiId = (shopProfile.upiId || '').trim();

  const items: SaleReceiptTextItem[] =
    receipt.items && receipt.items.length > 0
      ? receipt.items
      : [
          {
            productName: receipt.productName,
            quantity: receipt.quantity || 1,
            unitPrice: receipt.unitPrice,
            totalPrice: receipt.totalPrice,
            warrantyMonths: receipt.warrantyMonths,
            warrantyExpiry: receipt.warrantyExpiry
          }
        ];

  const billRef = (receipt.id || '').trim().toUpperCase();
  const balanceDue = Math.max(0, Math.round(Number(receipt.balanceDue) || 0));
  const paidAmount = Math.max(0, Math.round(Number(receipt.paidAmount) || 0));
  const totalPrice = Math.round(Number(receipt.totalPrice) || 0);
  const customerDisplay =
    (receipt.customerName || '').trim() || (lang === 'hi' ? 'ग्राहक' : 'Valued Customer');

  const lines: string[] = [];

  // Header: Shop Name, Address & Contact
  lines.push(`*${shopName}*`);
  if (displayAddress) {
    lines.push(`📍 ${displayAddress}`);
  }
  if (phone) {
    lines.push(`📞 ${phone}`);
  }
  lines.push(LINE);

  // Bill Metadata
  if (lang === 'hi') {
    lines.push(`*डिजिटल बिल*${billRef ? `  |  *#${billRef}*` : ''}`);
    lines.push(`📅 ${receipt.date}`);
    lines.push(`👤 ग्राहक: ${customerDisplay}`);
  } else {
    lines.push(`*DIGITAL BILL*${billRef ? `  |  *#${billRef}*` : ''}`);
    lines.push(`📅 ${receipt.date}`);
    lines.push(`👤 Customer: ${customerDisplay}`);
  }
  lines.push(LINE);

  // Items List
  lines.push(lang === 'hi' ? '*सामान / सर्विस:*' : '*Items / Service:*');
  items.forEach((item, index) => {
    lines.push(`${index + 1}. *${item.productName}*`);
    lines.push(`   ${item.quantity} × ₹${item.unitPrice} = *₹${item.totalPrice}*`);
    if (item.warrantyExpiry) {
      lines.push(
        lang === 'hi'
          ? `   🛡️ वारंटी: ${item.warrantyMonths || ''} माह (${item.warrantyExpiry} तक)`
          : `   🛡️ Warranty: ${item.warrantyMonths || ''} Months (Till ${item.warrantyExpiry})`
      );
    }
  });
  lines.push('');
  lines.push(LINE);

  // Totals & Payment Status
  if (lang === 'hi') {
    lines.push(`*कुल राशि:* *₹${totalPrice}*`);
    if (balanceDue > 0) {
      if (paidAmount > 0) {
        lines.push(`✅ जमा (${receipt.paidMode || 'Cash'}): *₹${paidAmount}*`);
      }
      lines.push(`⚠️ *उधार बाकी:* *₹${balanceDue}*`);
    } else {
      lines.push(`*भुगतान:* ${receipt.paymentMode} • *भुगतान पूर्ण ✅*`);
    }
    if (upiId && balanceDue > 0) {
      lines.push(`💳 UPI ID: ${upiId}`);
    }
    if (receipt.notes?.trim()) {
      lines.push(`📝 नोट: ${receipt.notes.trim()}`);
    }
  } else {
    lines.push(`*Grand Total:* *₹${totalPrice}*`);
    if (balanceDue > 0) {
      if (paidAmount > 0) {
        lines.push(`✅ Paid (${receipt.paidMode || 'Cash'}): *₹${paidAmount}*`);
      }
      lines.push(`⚠️ *Udhaar Baaki:* *₹${balanceDue}*`);
    } else {
      lines.push(`*Payment:* ${receipt.paymentMode} • *PAID ✅*`);
    }
    if (upiId && balanceDue > 0) {
      lines.push(`💳 UPI ID: ${upiId}`);
    }
    if (receipt.notes?.trim()) {
      lines.push(`📝 Note: ${receipt.notes.trim()}`);
    }
  }
  lines.push(LINE);

  // Warranty Note + Instagram Follow CTA + Footer
  lines.push(
    lang === 'hi'
      ? '_वारंटी क्लेम के लिए यह बिल ज़रूर दिखाएं।_'
      : '_Please show this bill for warranty claim._'
  );

  if (instaHandle || instaUrl) {
    lines.push(
      lang === 'hi'
        ? '📸 *नए ऑफर्स और अपडेट्स के लिए फॉलो करें:*'
        : '📸 *Follow for New Offers & Updates:*'
    );
    if (instaHandle) {
      lines.push(`Instagram: *${instaHandle}*`);
    }
    if (instaUrl) {
      lines.push(instaUrl);
    }
    lines.push('');
  }

  lines.push(
    lang === 'hi'
      ? `🙏 _${shopName} पर आने के लिए धन्यवाद!_`
      : `🙏 _Thank you for visiting ${shopName}!_`
  );

  return lines.join('\n');
}
