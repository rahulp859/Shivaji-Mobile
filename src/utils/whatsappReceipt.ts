import { ShopProfile, DEFAULT_SHOP_PROFILE, formatWarrantyBadge } from '../types';
import { sanitizeWhatsAppText } from './security';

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

  // 1. Top: Only Shop Name
  lines.push(`*${shopName}*`);
  lines.push(LINE);

  // 2. Polite Greeting Message
  lines.push(
    lang === 'hi'
      ? `नमस्ते ${customerDisplay} जी, खरीदारी / सेवा के लिए धन्यवाद! आपका डिजिटल बिल नीचे दिया गया है।`
      : `Hello ${customerDisplay}, thank you for choosing us! Here is your digital bill.`
  );
  lines.push(LINE);

  // 3. Bill Metadata & Items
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
    if (item.warrantyExpiry || (item.warrantyMonths && item.warrantyMonths > 0)) {
      if (lang === 'hi') {
        const hiDuration =
          item.warrantyMonths === 12
            ? '1 साल'
            : item.warrantyMonths && item.warrantyMonths > 0
              ? `${item.warrantyMonths} माह`
              : '';
        const hiExpiry = item.warrantyExpiry ? ` (${item.warrantyExpiry} तक)` : '';
        lines.push(`   🛡️ वारंटी: ${hiDuration || 'कवर'}${hiExpiry}`);
      } else {
        const badge = formatWarrantyBadge(item.warrantyMonths, item.warrantyExpiry);
        if (badge) {
          lines.push(`   🛡️ ${badge}`);
        }
      }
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

  lines.push(
    lang === 'hi'
      ? '_वारंटी क्लेम के लिए यह बिल ज़रूर दिखाएं।_'
      : '_Please show this bill for warranty claim._'
  );
  lines.push(LINE);

  // 4. Follow for New Offers & Updates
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
    lines.push(LINE);
  }

  // 5. Bottom: Address & Contact + Thank You
  if (displayAddress) {
    lines.push(`📍 ${displayAddress}`);
  }
  if (phone) {
    lines.push(`📞 ${phone}`);
  }
  lines.push(
    lang === 'hi'
      ? `🙏 _${shopName} पर आने के लिए धन्यवाद!_`
      : `🙏 _Thank you for visiting ${shopName}!_`
  );

  return sanitizeWhatsAppText(lines.join('\n'), 3500);
}

export interface RepairStatusMessageJob {
  jobToken: string;
  customerName: string;
  deviceBrand: string;
  deviceModel: string;
  problemDescription: string;
  status: string;
  estimatedCost?: number;
  finalCost?: number;
  advancePaid?: number;
  expectedDeliveryDate?: string;
}

export function buildRepairStatusWhatsAppMessage(
  job: RepairStatusMessageJob,
  shopProfile?: ShopProfile,
  fallbackUpiId?: string,
  lang: ReceiptLanguage = 'en'
): string {
  const shopName = (shopProfile?.shopName || DEFAULT_SHOP_PROFILE.shopName).trim().toUpperCase();
  const rawAddress = (shopProfile?.address || DEFAULT_SHOP_PROFILE.address || '').trim();
  const address =
    lang === 'hi' && rawAddress.toLowerCase() === DEFAULT_BAGDONA_EN
      ? DEFAULT_BAGDONA_HI
      : rawAddress;
  const phone = (shopProfile?.phone || DEFAULT_SHOP_PROFILE.phone || '').trim();
  const rawHandle = (shopProfile?.instagramHandle || DEFAULT_SHOP_PROFILE.instagramHandle || '').trim();
  const instaHandle = rawHandle
    ? rawHandle.startsWith('@')
      ? rawHandle
      : `@${rawHandle}`
    : '';
  const instaUrl = (shopProfile?.instagramUrl || DEFAULT_SHOP_PROFILE.instagramUrl || '').trim();
  const upiId = (shopProfile?.upiId || fallbackUpiId || '').trim();

  const customerName =
    (job.customerName || '').trim() || (lang === 'hi' ? 'ग्राहक' : 'Customer');
  const deviceLabel =
    `${job.deviceBrand || ''} ${job.deviceModel || ''}`.trim() ||
    (lang === 'hi' ? 'मोबाइल' : 'Mobile');
  const token = (job.jobToken || '').trim().toUpperCase();
  const work = (job.problemDescription || '').trim();
  const bill = Math.round(Number((job.finalCost || 0) > 0 ? job.finalCost : job.estimatedCost) || 0);
  const adv = Math.round(Number(job.advancePaid) || 0);
  const bal = Math.max(0, bill - adv);

  let introMessage = '';
  let statusBadge = job.status;

  if (lang === 'hi') {
    if (job.status === 'Ready') {
      statusBadge = '✅ तैयार है (READY FOR PICKUP)';
      introMessage = `नमस्ते ${customerName} जी, आपका *${deviceLabel}* रिपेयर होकर बिल्कुल *तैयार (READY)* है! कृपया दुकान पर आकर अपना फोन प्राप्त कर लें।`;
    } else if (job.status === 'In Progress') {
      statusBadge = '🔧 रिपेयरिंग चालू है (In Progress)';
      introMessage = `नमस्ते ${customerName} जी, आपके *${deviceLabel}* पर रिपेयरिंग का काम चल रहा है। तैयार होते ही आपको तुरंत सूचित कर दिया जाएगा।`;
    } else if (job.status === 'Waiting Parts') {
      statusBadge = '⏳ पार्ट की प्रतीक्षा (Waiting Parts)';
      introMessage = `नमस्ते ${customerName} जी, आपके *${deviceLabel}* के लिए ओरिजिनल स्पेयर पार्ट मंगवाया गया है। पार्ट आते ही रिपेयर पूरा करके आपको अपडेट करेंगे।`;
    } else if (job.status === 'Delivered') {
      statusBadge = '✅ डिलीवर हो गया (Delivered)';
      introMessage = `नमस्ते ${customerName} जी, आपका *${deviceLabel}* सुरक्षित रूप से डिलीवर कर दिया गया है। हमारी सेवा चुनने के लिए धन्यवाद!`;
    } else if (job.status === 'Cancelled') {
      statusBadge = '❌ रद्द (Cancelled)';
      introMessage = `नमस्ते ${customerName} जी, आपके *${deviceLabel}* का रिपेयर जॉब रद्द कर दिया गया है। कृपया अपना डिवाइस दुकान से प्राप्त कर लें।`;
    } else {
      statusBadge = '🕒 कतार में है (Pending)';
      introMessage = `नमस्ते ${customerName} जी, आपका *${deviceLabel}* रिपेयर के लिए सुरक्षित प्राप्त हो गया है। जल्द ही काम शुरू करके आपको अपडेट देंगे।`;
    }
  } else {
    if (job.status === 'Ready') {
      statusBadge = '✅ READY FOR PICKUP';
      introMessage = `Hello ${customerName}, your *${deviceLabel}* repair is complete and *READY* for pickup! Please visit our shop to collect your device.`;
    } else if (job.status === 'In Progress') {
      statusBadge = '🔧 In Progress';
      introMessage = `Hello ${customerName}, repair work is currently underway on your *${deviceLabel}*. We will notify you as soon as it is ready.`;
    } else if (job.status === 'Waiting Parts') {
      statusBadge = '⏳ Waiting for Parts';
      introMessage = `Hello ${customerName}, we have ordered the required spare part for your *${deviceLabel}*. We will complete the repair and update you as soon as it arrives.`;
    } else if (job.status === 'Delivered') {
      statusBadge = '✅ Delivered';
      introMessage = `Hello ${customerName}, your *${deviceLabel}* has been safely delivered. Thank you for trusting our service!`;
    } else if (job.status === 'Cancelled') {
      statusBadge = '❌ Cancelled';
      introMessage = `Hello ${customerName}, the repair job for your *${deviceLabel}* has been cancelled. Please collect your device from the shop.`;
    } else {
      statusBadge = '🕒 Pending (In Queue)';
      introMessage = `Hello ${customerName}, we have safely received your *${deviceLabel}* for repair. We will start work soon and keep you updated.`;
    }
  }

  const lines: string[] = [];

  // 1. Top: Only Shop Name
  lines.push(`*${shopName}*`);
  lines.push(LINE);

  // 2. Polite Customer Message
  lines.push(introMessage);
  lines.push(LINE);

  // 3. Repair Status Details
  if (lang === 'hi') {
    lines.push(`*रिपेयर स्टेटस*${token ? `  |  *#${token}*` : ''}`);
    lines.push(`👤 ग्राहक: ${customerName}`);
    lines.push(`📱 मोबाइल: *${deviceLabel}*`);
    if (work) {
      lines.push(`🔧 काम: ${work}`);
    }
    lines.push(`📌 स्टेटस: *${statusBadge}*`);

    if (job.status === 'Ready' && bill > 0) {
      lines.push(
        `💰 कुल बिल: *₹${bill.toLocaleString('en-IN')}*${
          adv > 0 ? ` | एडवांस: ₹${adv.toLocaleString('en-IN')}` : ''
        }`
      );
      if (bal > 0) {
        lines.push(`💵 *बाकी राशि: ₹${bal.toLocaleString('en-IN')}*`);
        if (upiId) {
          lines.push(`💳 UPI ID: ${upiId}`);
        }
      } else {
        lines.push(`✅ *भुगतान पूर्ण*`);
      }
    } else if (bill > 0) {
      lines.push(
        `💰 अनुमानित खर्च: ₹${bill.toLocaleString('en-IN')}${
          adv > 0 ? ` | एडवांस: ₹${adv.toLocaleString('en-IN')}` : ''
        }`
      );
    }
  } else {
    lines.push(`*REPAIR STATUS*${token ? `  |  *#${token}*` : ''}`);
    lines.push(`👤 Customer: ${customerName}`);
    lines.push(`📱 Device: *${deviceLabel}*`);
    if (work) {
      lines.push(`🔧 Work: ${work}`);
    }
    lines.push(`📌 Status: *${statusBadge}*`);

    if (job.status === 'Ready' && bill > 0) {
      lines.push(
        `💰 Total Bill: *₹${bill.toLocaleString('en-IN')}*${
          adv > 0 ? ` | Advance: ₹${adv.toLocaleString('en-IN')}` : ''
        }`
      );
      if (bal > 0) {
        lines.push(`💵 *Balance Payable: ₹${bal.toLocaleString('en-IN')}*`);
        if (upiId) {
          lines.push(`💳 UPI ID: ${upiId}`);
        }
      } else {
        lines.push(`✅ *Payment Settled*`);
      }
    } else if (bill > 0) {
      lines.push(
        `💰 Estimate: ₹${bill.toLocaleString('en-IN')}${
          adv > 0 ? ` | Advance: ₹${adv.toLocaleString('en-IN')}` : ''
        }`
      );
    }
  }

  lines.push(LINE);

  // 4. Follow for New Offers & Updates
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
    lines.push(LINE);
  }

  // 5. Bottom: Address & Contact
  if (address) {
    lines.push(`📍 ${address}`);
  }
  if (phone) {
    lines.push(`📞 ${phone}`);
  }
  lines.push(
    lang === 'hi'
      ? `🙏 _${shopName} चुनने के लिए धन्यवाद!_`
      : `🙏 _Thank you for choosing ${shopName}!_`
  );

  return sanitizeWhatsAppText(lines.join('\n'), 3500);
}
