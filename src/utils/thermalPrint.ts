import { RepairJob, ShopProfile, DEFAULT_SHOP_PROFILE, formatWarrantyBadge } from '../types';
import { escapeHtml } from './security';

export type ThermalPaperWidth = '58mm' | '80mm';

export interface ThermalReceiptItem {
  name: string;
  quantity: number;
  unitPrice: number;
  warrantyMonths?: number;
  warrantyExpiry?: string;
}

export interface ThermalReceiptData {
  invoiceId: string;
  date: string;
  customerName?: string;
  customerPhone?: string;
  paymentMode?: string;
  notes?: string;
  totalAmount: number;
  paidAmount?: number;
  paidMode?: string;
  balanceDue?: number;
  items: ThermalReceiptItem[];
}

function formatDateTimeIN(dateStr: string): string {
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr || '';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
}

function formatDateIN(dateStr?: string): string {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

/**
 * Renders HTML into a hidden off-screen iframe and triggers the browser / Android WebView print dialog.
 * Avoids window.open popups and cleans up cleanly after printing.
 */
export function printHtmlViaHiddenIframe(htmlContent: string): void {
  const existing = document.getElementById('thermal-print-iframe');
  if (existing && existing.parentNode) {
    existing.parentNode.removeChild(existing);
  }

  const iframe = document.createElement('iframe');
  iframe.id = 'thermal-print-iframe';
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.setAttribute('aria-hidden', 'true');

  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    iframe.remove();
    return;
  }

  doc.open();
  doc.write(htmlContent);
  doc.close();

  const triggerPrint = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      // Ignore print cancellation errors
    } finally {
      window.setTimeout(() => {
        if (iframe.parentNode) {
          iframe.parentNode.removeChild(iframe);
        }
      }, 2500);
    }
  };

  if (iframe.contentWindow?.document.readyState === 'complete') {
    window.setTimeout(triggerPrint, 120);
  } else {
    iframe.onload = () => window.setTimeout(triggerPrint, 120);
  }
}

/**
 * Print a 58mm or 80mm thermal POS Sales Receipt.
 */
export function printThermalReceipt(
  receipt: ThermalReceiptData,
  paperWidth: ThermalPaperWidth = '58mm',
  shopUpiId?: string,
  shopProfile?: Partial<ShopProfile>
): void {
  const is58 = paperWidth === '58mm';
  const contentWidth = is58 ? '54mm' : '74mm';
  const baseFont = is58 ? '11px' : '12.5px';
  const titleFont = is58 ? '15px' : '18px';
  const subFont = is58 ? '9.5px' : '11px';

  const resolvedShopName = escapeHtml((shopProfile?.shopName || DEFAULT_SHOP_PROFILE.shopName).trim());
  const resolvedTagline = escapeHtml((shopProfile?.tagline ?? DEFAULT_SHOP_PROFILE.tagline).trim());
  const resolvedAddress = shopProfile?.address ? escapeHtml(shopProfile.address.trim()) : '';
  const resolvedPhone = shopProfile?.phone ? escapeHtml(shopProfile.phone.trim()) : '';
  const resolvedGstin = shopProfile?.gstin ? escapeHtml(shopProfile.gstin.trim()) : '';
  const resolvedFooter = escapeHtml((shopProfile?.receiptFooter || DEFAULT_SHOP_PROFILE.receiptFooter).trim());

  const itemsHtml = receipt.items
    .map((item) => {
      const qty = Number(item.quantity) || 1;
      const rate = Number(item.unitPrice) || 0;
      const lineTotal = Math.round(qty * rate);
      const formattedWarranty = formatWarrantyBadge(
        item.warrantyMonths,
        item.warrantyExpiry ? formatDateIN(item.warrantyExpiry) : undefined
      );
      const warrantyLine = formattedWarranty
        ? `<div class="sub">${escapeHtml(formattedWarranty)}</div>`
        : '';
      return `
        <tr>
          <td class="item-name" colspan="3">${escapeHtml(item.name)}${warrantyLine}</td>
        </tr>
        <tr class="item-nums">
          <td>${qty} x ₹${rate.toLocaleString('en-IN')}</td>
          <td></td>
          <td class="right bold">₹${lineTotal.toLocaleString('en-IN')}</td>
        </tr>
      `;
    })
    .join('');

  const safeInvoice = escapeHtml(receipt.invoiceId);
  const safeDate = escapeHtml(formatDateTimeIN(receipt.date));
  const safeCustomer = receipt.customerName ? escapeHtml(receipt.customerName) : 'Walk-in Customer';
  const safePhone = receipt.customerPhone ? escapeHtml(receipt.customerPhone) : '';
  const safeMode = escapeHtml(receipt.paymentMode || 'Cash');
  const safeNotes = receipt.notes ? escapeHtml(receipt.notes) : '';
  const safeUpi = (shopUpiId || shopProfile?.upiId) ? escapeHtml((shopUpiId || shopProfile?.upiId || '').trim()) : '';
  const totalFormatted = Math.round(Number(receipt.totalAmount) || 0).toLocaleString('en-IN');
  const hasPartialOrDue =
    typeof receipt.balanceDue === 'number' && receipt.balanceDue > 0;
  const paidFormatted = Math.round(Number(receipt.paidAmount) || 0).toLocaleString('en-IN');
  const dueFormatted = Math.round(Number(receipt.balanceDue) || 0).toLocaleString('en-IN');
  const safePaidMode = receipt.paidMode ? escapeHtml(receipt.paidMode) : '';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Thermal Receipt ${safeInvoice}</title>
  <style>
    @page {
      size: ${paperWidth} auto;
      margin: 0;
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    html, body {
      width: ${paperWidth};
      background: #ffffff;
      color: #000000;
      font-family: 'Courier New', Courier, monospace;
      font-size: ${baseFont};
      line-height: 1.32;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .ticket {
      width: ${contentWidth};
      margin: 0 auto;
      padding: 3mm 1mm 6mm;
    }
    .center { text-align: center; }
    .right { text-align: right; }
    .bold { font-weight: 700; }
    .shop-name {
      font-size: ${titleFont};
      font-weight: 900;
      letter-spacing: 0.6px;
      text-transform: uppercase;
    }
    .shop-sub {
      font-size: ${subFont};
      margin-top: 2px;
    }
    .divider {
      border-top: 1px dashed #000;
      margin: 5px 0;
    }
    .divider-solid {
      border-top: 1.5px solid #000;
      margin: 5px 0;
    }
    .meta-row {
      display: flex;
      justify-content: space-between;
      gap: 4px;
      font-size: ${subFont};
      margin-bottom: 2px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    th {
      font-size: ${subFont};
      text-align: left;
      border-bottom: 1px dashed #000;
      padding-bottom: 3px;
      margin-bottom: 3px;
    }
    td {
      vertical-align: top;
      padding-top: 2px;
    }
    .item-name {
      font-weight: 700;
      padding-top: 4px;
      word-break: break-word;
    }
    .item-nums td {
      font-size: ${subFont};
      padding-bottom: 3px;
      border-bottom: 1px dotted #888;
    }
    .sub {
      font-size: ${is58 ? '8.5px' : '9.5px'};
      font-weight: 400;
    }
    .grand-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: ${is58 ? '14px' : '16px'};
      font-weight: 900;
      padding: 4px 0;
    }
    .upi-box {
      border: 1px dashed #000;
      padding: 4px;
      margin-top: 6px;
      text-align: center;
      font-size: ${subFont};
    }
    .footer {
      margin-top: 8px;
      font-size: ${subFont};
      text-align: center;
    }
  </style>
</head>
<body>
  <div class="ticket">
    <div class="center">
      <div class="shop-name">${resolvedShopName}</div>
      ${resolvedTagline ? `<div class="shop-sub">${resolvedTagline}</div>` : ''}
      ${resolvedAddress ? `<div class="shop-sub">${resolvedAddress}</div>` : ''}
      ${resolvedPhone ? `<div class="shop-sub">Ph: ${resolvedPhone}</div>` : ''}
      ${resolvedGstin ? `<div class="shop-sub">GSTIN: ${resolvedGstin}</div>` : ''}
      <div class="shop-sub bold">CASH / RETAIL RECEIPT</div>
    </div>

    <div class="divider"></div>

    <div class="meta-row"><span>Bill No:</span><span class="bold">${safeInvoice}</span></div>
    <div class="meta-row"><span>Date:</span><span>${safeDate}</span></div>
    <div class="meta-row"><span>Customer:</span><span class="bold">${safeCustomer}</span></div>
    ${safePhone ? `<div class="meta-row"><span>Mobile:</span><span>${safePhone}</span></div>` : ''}
    <div class="meta-row"><span>Payment:</span><span class="bold">${safeMode}</span></div>

    <div class="divider"></div>

    <table>
      <thead>
        <tr>
          <th>Item / Qty x Rate</th>
          <th></th>
          <th class="right">Amt</th>
        </tr>
      </thead>
      <tbody>
        ${itemsHtml}
      </tbody>
    </table>

    <div class="divider-solid"></div>

    <div class="grand-row">
      <span>TOTAL</span>
      <span>₹${totalFormatted}</span>
    </div>

    ${
      hasPartialOrDue
        ? `<div class="meta-row"><span>Paid (Jama${safePaidMode ? ` - ${safePaidMode}` : ''}):</span><span class="bold">₹${paidFormatted}</span></div>
           <div class="meta-row bold" style="border-top:1px dashed #000;padding-top:3px;margin-top:3px;"><span>UDHAAR BAAKI:</span><span>₹${dueFormatted}</span></div>`
        : ''
    }

    ${safeNotes ? `<div class="divider"></div><div class="sub">Note: ${safeNotes}</div>` : ''}

    ${safeUpi ? `<div class="upi-box"><div class="bold">UPI PAYMENT ID</div><div>${safeUpi}</div></div>` : ''}

    <div class="divider"></div>
    <div class="footer">
      <div>Goods once sold are subject to</div>
      <div>warranty terms printed above.</div>
      <div class="bold" style="margin-top:4px;">${resolvedFooter}</div>
    </div>
  </div>
</body>
</html>`;

  printHtmlViaHiddenIframe(html);
}

/**
 * Print a 58mm or 80mm Repair Job Card Token Slip (Customer Slip or Counter/Device Tag).
 */
export function printThermalJobSlip(
  job: RepairJob,
  paperWidth: ThermalPaperWidth = '58mm',
  copyType: 'customer' | 'counter' = 'customer',
  shopProfile?: Partial<ShopProfile>
): void {
  const is58 = paperWidth === '58mm';
  const contentWidth = is58 ? '54mm' : '74mm';
  const baseFont = is58 ? '11px' : '12.5px';
  const tokenFont = is58 ? '20px' : '24px';
  const subFont = is58 ? '9.5px' : '11px';
  const resolvedShopName = escapeHtml((shopProfile?.shopName || DEFAULT_SHOP_PROFILE.shopName).trim());
  const resolvedPhone = shopProfile?.phone ? escapeHtml(shopProfile.phone.trim()) : '';
  const resolvedAddress = shopProfile?.address ? escapeHtml(shopProfile.address.trim()) : '';

  const safeToken = escapeHtml(job.jobToken);
  const safeCustomer = escapeHtml(job.customerName);
  const safePhone = escapeHtml(job.customerPhone);
  const safeDevice = escapeHtml(`${job.deviceBrand} ${job.deviceModel}`.trim());
  const safeFault = escapeHtml(job.problemDescription);
  const safeDate = escapeHtml(formatDateTimeIN(job.createdAt));
  const safeDelivery = escapeHtml(formatDateIN(job.expectedDeliveryDate));
  const safeStatus = escapeHtml(job.status);
  const safeTech = job.technicianName ? escapeHtml(job.technicianName) : '';
  const safeImei = job.imeiOrSerial ? escapeHtml(job.imeiOrSerial) : '';
  const safePasscode = job.passcodeNote ? escapeHtml(job.passcodeNote) : '';
  const accessories =
    job.accessoriesReceived && job.accessoriesReceived.length > 0
      ? escapeHtml(job.accessoriesReceived.join(', '))
      : 'Phone Only (No Accessories)';

  const estimate = Math.round(Number(job.finalCost > 0 ? job.finalCost : job.estimatedCost) || 0);
  const advance = Math.round(Number(job.advancePaid) || 0);
  const balance = Math.max(0, estimate - advance);
  const copyTitle = copyType === 'customer' ? 'CUSTOMER JOB SLIP' : 'COUNTER / WORKSHOP TAG';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Job Slip ${safeToken}</title>
  <style>
    @page {
      size: ${paperWidth} auto;
      margin: 0;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: ${paperWidth};
      background: #ffffff;
      color: #000000;
      font-family: 'Courier New', Courier, monospace;
      font-size: ${baseFont};
      line-height: 1.3;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .ticket {
      width: ${contentWidth};
      margin: 0 auto;
      padding: 3mm 1mm 6mm;
    }
    .center { text-align: center; }
    .bold { font-weight: 700; }
    .shop-name { font-size: ${is58 ? '14px' : '17px'}; font-weight: 900; }
    .badge {
      display: inline-block;
      border: 1.5px solid #000;
      padding: 2px 6px;
      margin-top: 3px;
      font-size: ${subFont};
      font-weight: 700;
    }
    .token-box {
      border: 2px solid #000;
      padding: 4px 2px;
      margin: 6px 0;
      text-align: center;
    }
    .token-num {
      font-size: ${tokenFont};
      font-weight: 900;
      letter-spacing: 1px;
    }
    .divider { border-top: 1px dashed #000; margin: 5px 0; }
    .row {
      display: flex;
      justify-content: space-between;
      gap: 4px;
      font-size: ${subFont};
      margin-bottom: 2px;
    }
    .block {
      font-size: ${subFont};
      margin-bottom: 4px;
      word-break: break-word;
    }
    .totals {
      border-top: 1px dashed #000;
      border-bottom: 1px dashed #000;
      padding: 4px 0;
      margin: 5px 0;
    }
    .bal-row {
      display: flex;
      justify-content: space-between;
      font-size: ${is58 ? '13px' : '15px'};
      font-weight: 900;
      margin-top: 2px;
    }
    .terms {
      font-size: ${is58 ? '8.5px' : '9.5px'};
      margin-top: 6px;
      line-height: 1.3;
    }
  </style>
</head>
<body>
  <div class="ticket">
    <div class="center">
      <div class="shop-name">${resolvedShopName}</div>
      ${resolvedAddress ? `<div style="font-size:${subFont};margin-top:1px;">${resolvedAddress}</div>` : ''}
      ${resolvedPhone ? `<div style="font-size:${subFont};">Ph: ${resolvedPhone}</div>` : ''}
      <div class="badge">${copyTitle}</div>
    </div>

    <div class="token-box">
      <div style="font-size:${subFont};">REPAIR TOKEN NO</div>
      <div class="token-num">${safeToken}</div>
    </div>

    <div class="row"><span>Date:</span><span>${safeDate}</span></div>
    <div class="row"><span>Status:</span><span class="bold">${safeStatus}</span></div>
    <div class="row"><span>Est. Delivery:</span><span class="bold">${safeDelivery}</span></div>

    <div class="divider"></div>

    <div class="row"><span>Customer:</span><span class="bold">${safeCustomer}</span></div>
    <div class="row"><span>Mobile:</span><span class="bold">${safePhone}</span></div>
    <div class="row"><span>Device:</span><span class="bold">${safeDevice}</span></div>
    ${safeImei ? `<div class="row"><span>IMEI/SN:</span><span>${safeImei}</span></div>` : ''}
    ${
      copyType === 'counter' && safePasscode
        ? `<div class="row"><span>Lock/PIN:</span><span class="bold">${safePasscode}</span></div>`
        : ''
    }
    ${safeTech ? `<div class="row"><span>Tech:</span><span>${safeTech}</span></div>` : ''}

    <div class="divider"></div>

    <div class="block"><span class="bold">Fault:</span> ${safeFault}</div>
    <div class="block"><span class="bold">Accessories:</span> ${accessories}</div>

    <div class="totals">
      <div class="row"><span>${job.finalCost > 0 ? 'Final Bill:' : 'Est. Cost:'}</span><span class="bold">₹${estimate.toLocaleString('en-IN')}</span></div>
      <div class="row"><span>Advance Paid:</span><span>₹${advance.toLocaleString('en-IN')}</span></div>
      <div class="bal-row"><span>BALANCE DUE:</span><span>₹${balance.toLocaleString('en-IN')}</span></div>
    </div>

    ${
      copyType === 'customer'
        ? `<div class="terms">
            <div>* Please bring this slip at the time of delivery.</div>
            <div>* Shop is not responsible for data loss during repair.</div>
            <div>* Unclaimed devices after 30 days are not guaranteed.</div>
          </div>`
        : `<div class="terms center bold">ATTACH THIS TAG WITH CUSTOMER DEVICE</div>`
    }
  </div>
</body>
</html>`;

  printHtmlViaHiddenIframe(html);
}
