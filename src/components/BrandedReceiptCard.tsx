import React from 'react';
import {
  DEFAULT_SHOP_BRANDING,
  DEFAULT_SHOP_PROFILE,
  ShopBrandingSettings,
  ShopProfile
} from '../types';

export const DEFAULT_MASTER_LOGO_SRC =
  './assets/aistudio/00_Original_Master_Logo_a3504ad0.png';

export interface BrandedReceiptLineItem {
  description: string;
  subtext?: string;
  warrantyText?: string;
  quantity?: number;
  rate?: number;
  amount: number;
}

export interface BrandedReceiptCardData {
  documentType: 'INVOICE' | 'REPAIR SLIP' | 'KHATA STATEMENT' | 'WARRANTY SLIP';
  referenceId: string;
  date: string;
  customerName: string;
  customerPhone?: string;
  deviceModel?: string;
  statusLabel: string;
  statusTone?: 'paid' | 'due' | 'progress' | 'neutral';
  paymentMode?: string;
  items: BrandedReceiptLineItem[];
  subtotal: number;
  discount?: number;
  totalPayable: number;
  paidAmount: number;
  balanceDue: number;
  warrantyNote?: string;
  hasWarranty?: boolean;
}

interface BrandedReceiptCardProps {
  id?: string;
  data: BrandedReceiptCardData;
  shopProfile?: ShopProfile;
  brandingSettings?: ShopBrandingSettings;
  /** Render off-screen at fixed 720px width for crisp pixelRatio: 3 PNG export */
  offscreen?: boolean;
}

function formatInrDecimals(val: number): string {
  const safe = Number.isFinite(val) ? Math.max(0, Math.round(val * 100) / 100) : 0;
  return `₹${safe.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
}

function formatReceiptShortDate(rawDate: string): string {
  const parsed = new Date(rawDate);
  if (isNaN(parsed.getTime())) {
    const now = new Date();
    const day = String(now.getDate()).padStart(2, '0');
    const month = now.toLocaleString('en-US', { month: 'short' });
    return `${day}-${month}-${now.getFullYear()}`;
  }
  const day = String(parsed.getDate()).padStart(2, '0');
  const month = parsed.toLocaleString('en-US', { month: 'short' });
  return `${day}-${month}-${parsed.getFullYear()}`;
}

function formatDisplayPhone(rawPhone?: string): string {
  const trimmed = (rawPhone || '').trim();
  if (!trimmed) return 'Walk-in Customer';
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 10) {
    return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return trimmed;
}

function resolveBadgeTitle(docType: BrandedReceiptCardData['documentType']): string {
  switch (docType) {
    case 'KHATA STATEMENT':
      return 'KHATA PAYMENT RECEIPT';
    case 'WARRANTY SLIP':
      return 'WARRANTY & REPAIR RECEIPT';
    case 'REPAIR SLIP':
    case 'INVOICE':
    default:
      return 'INVOICE & REPAIR RECEIPT';
  }
}

function resolvePaidBracketTag(paymentMode: string | undefined, balanceDue: number, paidAmount: number): string {
  const modeUpper = (paymentMode || '').toUpperCase();
  if (balanceDue > 0) {
    if (paidAmount <= 0) return '(UDHAAR / DUE)';
    if (modeUpper.includes('UPI') || modeUpper.includes('PHONEPE') || modeUpper.includes('ONLINE') || modeUpper.includes('GPAY')) {
      return '(PARTIAL / ONLINE)';
    }
    return '(PARTIAL PAID)';
  }
  if (
    modeUpper.includes('UPI') ||
    modeUpper.includes('ONLINE') ||
    modeUpper.includes('PHONEPE') ||
    modeUpper.includes('GPAY') ||
    modeUpper.includes('QR') ||
    modeUpper.includes('CARD')
  ) {
    return '(PAID / ONLINE)';
  }
  if (modeUpper.includes('CASH')) {
    return '(PAID / CASH)';
  }
  return '(PAID)';
}

function resolvePaymentModeLabel(paymentMode?: string): { label: string; isUpi: boolean } {
  const raw = (paymentMode || '').trim();
  if (!raw) return { label: 'Cash', isUpi: false };
  const upper = raw.toUpperCase();
  if (upper.includes('PHONEPE')) return { label: raw, isUpi: true };
  if (upper === 'UPI' || upper === 'ONLINE' || upper.includes('UPI') || upper.includes('GPAY') || upper.includes('QR')) {
    return { label: upper === 'UPI' || upper === 'ONLINE' ? 'PhonePe / UPI' : raw, isUpi: true };
  }
  return { label: raw, isUpi: false };
}

function resolveAddressLine(rawAddress?: string): string {
  const addr = (rawAddress || '').trim();
  if (!addr || addr.toLowerCase() === 'chhatarpur chowk, main road, bagdona') {
    return 'Chhatarpur Chowk, Main Road, Bagdona, Betul (M.P.)';
  }
  return addr;
}

function resolveInstagramHandle(rawHandle?: string): string {
  const handle = (rawHandle || DEFAULT_SHOP_PROFILE.instagramHandle || '@shivaji_mobile_').trim();
  if (!handle) return '@shivaji_mobile_';
  return handle.startsWith('@') ? handle : `@${handle}`;
}

/**
 * Exact commercial Invoice & Repair Receipt template (`#shivaji-receipt-card`)
 * matching the Shivaji Mobile reference design at a fixed 720px canvas width
 * so `html-to-image` (`pixelRatio: 3`) exports a sharp, uniform PNG on every device.
 */
export const BrandedReceiptCard: React.FC<BrandedReceiptCardProps> = ({
  id = 'shivaji-receipt-card',
  data,
  shopProfile,
  brandingSettings,
  offscreen = false
}) => {
  const shop = { ...DEFAULT_SHOP_PROFILE, ...(shopProfile || {}) };
  const branding = { ...DEFAULT_SHOP_BRANDING, ...(brandingSettings || {}) };

  const hasCustomLogo = Boolean((branding.customLogoDataUrl || '').trim());
  const logoSrc = hasCustomLogo ? branding.customLogoDataUrl : DEFAULT_MASTER_LOGO_SRC;
  const qrSrc = (branding.upiQrImageDataUrl || '').trim();
  const signatureName =
    (branding.authorizedSignatureName || '').trim() ||
    shop.shopName ||
    DEFAULT_SHOP_BRANDING.authorizedSignatureName;

  const shopTitle = (shop.shopName || 'SHIVAJI MOBILE').trim().toUpperCase();
  const addressText = resolveAddressLine(shop.address);
  const shopPhoneText = ((shop.phone || DEFAULT_SHOP_PROFILE.phone || '9926557638, 8602574418').trim())
    .replace(/8602574148/g, '8602574418');
  const instaHandle = resolveInstagramHandle(shop.instagramHandle);
  const badgeTitle = resolveBadgeTitle(data.documentType);

  const tone: NonNullable<BrandedReceiptCardData['statusTone']> =
    data.statusTone || (data.balanceDue > 0 ? 'due' : 'paid');

  const statusVisual = {
    paid: { color: '#15803D', iconFill: '#16A34A' },
    progress: { color: '#1D4ED8', iconFill: '#2563EB' },
    due: { color: '#BE123C', iconFill: '#E11D48' },
    neutral: { color: '#334155', iconFill: '#475569' }
  }[tone];

  const discountVal = Math.max(0, Number(data.discount) || 0);
  const safeItems =
    data.items.length > 0
      ? data.items
      : [{ description: 'Billing Charges', quantity: 1, rate: data.totalPayable, amount: data.totalPayable }];

  const hasAnyItemWarranty =
    Boolean(data.hasWarranty) ||
    safeItems.some((item) => Boolean((item.warrantyText || '').trim()));

  const paidTag = resolvePaidBracketTag(data.paymentMode, data.balanceDue, data.paidAmount);
  const thankYouLine =
    (shop.receiptFooter || '').trim() &&
    !(shop.receiptFooter || '').toLowerCase().includes('display')
      ? (shop.receiptFooter || '').trim()
      : `Thank you for visiting ${shopTitle}!`;

  const cardElement = (
    <div
      id={id}
      style={{
        width: '720px',
        backgroundColor: '#F7F5F0',
        padding: '28px',
        boxSizing: 'border-box',
        color: '#0F172A',
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
        WebkitFontSmoothing: 'antialiased'
      }}
    >
      {/* CENTERED PURE WHITE ROUNDED-3XL RECEIPT CARD */}
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '24px',
          border: '1px solid #EAE6DD',
          boxShadow:
            '0 18px 40px -10px rgba(15, 23, 42, 0.14), 0 4px 12px -2px rgba(15, 23, 42, 0.06)',
          padding: '30px 32px 24px 32px',
          boxSizing: 'border-box'
        }}
      >
        {/* 1. TOP HEADER */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '16px'
          }}
        >
          {/* Shivaji Mobile Master Circular Logo */}
          <div
            style={{
              width: '70px',
              height: '70px',
              borderRadius: hasCustomLogo ? '14px' : '9999px',
              overflow: 'hidden',
              backgroundColor: '#FFFFFF',
              flexShrink: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: hasCustomLogo ? '1px solid #E2E8F0' : 'none'
            }}
          >
            <img
              src={logoSrc}
              alt={shopTitle}
              onError={(e) => {
                const target = e.currentTarget;
                if (!target.dataset.fallbackApplied) {
                  target.dataset.fallbackApplied = '1';
                  target.src = './logo.png';
                }
              }}
              style={{
                width: '100%',
                height: '100%',
                objectFit: hasCustomLogo ? 'contain' : 'cover',
                transform: hasCustomLogo ? 'none' : 'scale(1.04)',
                display: 'block'
              }}
            />
          </div>

          <div style={{ textAlign: 'left' }}>
            <div
              style={{
                fontSize: '36px',
                fontWeight: 900,
                color: '#0F172A',
                lineHeight: 1.04,
                letterSpacing: '0.01em'
              }}
            >
              {shopTitle}
            </div>
            <div
              style={{
                fontSize: '17px',
                fontWeight: 500,
                color: '#0F172A',
                marginTop: '3px',
                lineHeight: 1.25
              }}
            >
              &amp; Professional Mobile Repairing Center
            </div>
          </div>
        </div>

        {/* Thin Horizontal Divider */}
        <div
          style={{
            height: '1.5px',
            backgroundColor: '#94A3B8',
            marginTop: '14px',
            marginBottom: '10px'
          }}
        />

        {/* Centered Address & Contact Line */}
        <div
          style={{
            textAlign: 'center',
            fontSize: '14.5px',
            fontWeight: 500,
            color: '#0F172A',
            lineHeight: 1.4
          }}
        >
          {addressText}
          <span style={{ margin: '0 8px', color: '#64748B' }}>|</span>
          Mob: {shopPhoneText}
          {shop.gstin ? (
            <>
              <span style={{ margin: '0 8px', color: '#64748B' }}>|</span>
              GSTIN: {shop.gstin}
            </>
          ) : null}
        </div>

        {/* Centered Dark Navy Pill Badge */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            marginTop: '16px'
          }}
        >
          <div
            style={{
              backgroundColor: '#0F172A',
              color: '#FFFFFF',
              padding: '8px 26px',
              borderRadius: '12px',
              fontSize: '19.5px',
              fontWeight: 800,
              letterSpacing: '0.03em',
              textTransform: 'uppercase',
              lineHeight: 1.2
            }}
          >
            {badgeTitle}
          </div>
        </div>

        {/* Centered Invoice Metadata Line */}
        <div
          style={{
            textAlign: 'center',
            marginTop: '10px',
            fontSize: '14.5px',
            fontWeight: 500,
            color: '#0F172A'
          }}
        >
          Invoice No: <span style={{ fontWeight: 600 }}>{data.referenceId}</span>
          <span style={{ margin: '0 10px', color: '#64748B' }}>|</span>
          Date: <span style={{ fontWeight: 600 }}>{formatReceiptShortDate(data.date)}</span>
        </div>

        {/* 2. ROUNDED CUSTOMER & JOB SUMMARY BOX */}
        <div
          style={{
            marginTop: '18px',
            backgroundColor: '#F4F7FA',
            border: '1.5px solid #CBD5E1',
            borderRadius: '16px',
            padding: '17px 20px',
            display: 'grid',
            gridTemplateColumns: '150px 1fr',
            rowGap: '10px',
            columnGap: '12px',
            fontSize: '15.5px',
            lineHeight: 1.35
          }}
        >
          <div style={{ color: '#0F172A', fontWeight: 500 }}>Customer Name:</div>
          <div style={{ color: '#0F172A', fontWeight: 800 }}>
            {data.customerName || 'Walk-in Customer'}
          </div>

          <div style={{ color: '#0F172A', fontWeight: 500 }}>Mobile No:</div>
          <div
            style={{
              color: '#0F172A',
              fontWeight: 800,
              fontVariantNumeric: 'tabular-nums'
            }}
          >
            {formatDisplayPhone(data.customerPhone)}
          </div>

          {data.deviceModel && (
            <>
              <div style={{ color: '#0F172A', fontWeight: 500 }}>Handset / Model:</div>
              <div style={{ color: '#0F172A', fontWeight: 800 }}>{data.deviceModel}</div>
            </>
          )}

          <div style={{ color: '#0F172A', fontWeight: 500 }}>Job Status:</div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '7px',
              fontWeight: 800,
              color: statusVisual.color,
              textTransform: 'uppercase',
              letterSpacing: '0.01em'
            }}
          >
            {tone === 'paid' ? (
              <svg
                width="19"
                height="19"
                viewBox="0 0 20 20"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                style={{ flexShrink: 0 }}
              >
                <circle cx="10" cy="10" r="9.5" fill={statusVisual.iconFill} />
                <path
                  d="M6 10.3L8.7 13L14.2 7.2"
                  stroke="#FFFFFF"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ) : (
              <svg
                width="18"
                height="18"
                viewBox="0 0 20 20"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                style={{ flexShrink: 0 }}
              >
                <circle cx="10" cy="10" r="9" fill={statusVisual.iconFill} />
                <circle cx="10" cy="10" r="3.2" fill="#FFFFFF" />
              </svg>
            )}
            <span>{data.statusLabel}</span>
          </div>
        </div>

        {/* 3. STRUCTURED ITEMIZED TABLE */}
        <div
          style={{
            marginTop: '20px',
            border: '1.5px solid #CBD5E1',
            borderTopLeftRadius: '12px',
            borderTopRightRadius: '12px',
            borderBottomLeftRadius: '12px',
            borderBottomRightRadius: '0px',
            overflow: 'hidden'
          }}
        >
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              tableLayout: 'fixed'
            }}
          >
            <thead>
              <tr
                style={{
                  backgroundColor: '#0F172A',
                  color: '#FFFFFF'
                }}
              >
                <th
                  style={{
                    width: '44px',
                    padding: '11px 6px',
                    textAlign: 'center',
                    fontSize: '14.5px',
                    fontWeight: 700,
                    borderRight: '1px solid #475569'
                  }}
                >
                  No
                </th>
                <th
                  style={{
                    padding: '11px 12px',
                    textAlign: 'left',
                    fontSize: '14.5px',
                    fontWeight: 700,
                    borderRight: '1px solid #475569'
                  }}
                >
                  Items &amp; Charges
                </th>
                <th
                  style={{
                    width: '52px',
                    padding: '11px 6px',
                    textAlign: 'center',
                    fontSize: '14.5px',
                    fontWeight: 700,
                    borderRight: '1px solid #475569'
                  }}
                >
                  Qty
                </th>
                <th
                  style={{
                    width: '96px',
                    padding: '11px 10px',
                    textAlign: 'right',
                    fontSize: '14.5px',
                    fontWeight: 700,
                    borderRight: '1px solid #475569',
                    fontVariantNumeric: 'tabular-nums'
                  }}
                >
                  Rate
                </th>
                <th
                  style={{
                    width: '120px',
                    padding: '11px 12px',
                    textAlign: 'right',
                    fontSize: '14.5px',
                    fontWeight: 700,
                    fontVariantNumeric: 'tabular-nums'
                  }}
                >
                  Amount
                </th>
              </tr>
            </thead>

            <tbody>
              {safeItems.map((item, idx) => {
                const qty = Number(item.quantity) > 0 ? Number(item.quantity) : 1;
                const rate =
                  item.rate !== undefined && Number.isFinite(Number(item.rate))
                    ? Number(item.rate)
                    : qty > 0
                      ? item.amount / qty
                      : item.amount;
                const warrantyText = (item.warrantyText || '').trim();
                const nonWarrantySubtext =
                  item.subtext && !item.subtext.toLowerCase().includes('warranty')
                    ? item.subtext
                    : '';

                return (
                  <tr
                    key={`${idx}_${item.description}`}
                    style={{
                      backgroundColor: idx % 2 === 1 ? '#F4F7FA' : '#FFFFFF',
                      borderTop: '1px solid #CBD5E1'
                    }}
                  >
                    <td
                      style={{
                        padding: '11px 6px',
                        textAlign: 'center',
                        fontSize: '14.5px',
                        fontWeight: 500,
                        color: '#0F172A',
                        borderRight: '1px solid #CBD5E1',
                        verticalAlign: 'top'
                      }}
                    >
                      {idx + 1}.
                    </td>
                    <td
                      style={{
                        padding: '11px 12px',
                        textAlign: 'left',
                        borderRight: '1px solid #CBD5E1',
                        verticalAlign: 'top'
                      }}
                    >
                      <div
                        style={{
                          fontSize: '14.5px',
                          fontWeight: 600,
                          color: '#0F172A',
                          lineHeight: 1.35
                        }}
                      >
                        {item.description}
                      </div>
                      {warrantyText && (
                        <div
                          style={{
                            fontSize: '11.5px',
                            fontWeight: 600,
                            color: '#047857',
                            marginTop: '3px',
                            lineHeight: 1.3
                          }}
                        >
                          {warrantyText}
                        </div>
                      )}
                      {nonWarrantySubtext && (
                        <div
                          style={{
                            fontSize: '11.5px',
                            fontWeight: 400,
                            color: '#64748B',
                            marginTop: '2px',
                            lineHeight: 1.3
                          }}
                        >
                          {nonWarrantySubtext}
                        </div>
                      )}
                    </td>
                    <td
                      style={{
                        padding: '11px 6px',
                        textAlign: 'center',
                        fontSize: '14.5px',
                        fontWeight: 500,
                        color: '#0F172A',
                        borderRight: '1px solid #CBD5E1',
                        fontVariantNumeric: 'tabular-nums',
                        verticalAlign: 'top'
                      }}
                    >
                      {qty}
                    </td>
                    <td
                      style={{
                        padding: '11px 10px',
                        textAlign: 'right',
                        fontSize: '14px',
                        fontWeight: 500,
                        color: '#334155',
                        borderRight: '1px solid #CBD5E1',
                        fontVariantNumeric: 'tabular-nums',
                        whiteSpace: 'nowrap',
                        verticalAlign: 'top'
                      }}
                    >
                      {formatInrDecimals(rate)}
                    </td>
                    <td
                      style={{
                        padding: '11px 12px',
                        textAlign: 'right',
                        fontSize: '14.5px',
                        fontWeight: 600,
                        color: '#0F172A',
                        fontVariantNumeric: 'tabular-nums',
                        whiteSpace: 'nowrap',
                        verticalAlign: 'top'
                      }}
                    >
                      {formatInrDecimals(item.amount)}
                    </td>
                  </tr>
                );
              })}

              {/* SUMMARY ROWS INSIDE TABLE GRID (WITH THICK NAVY TOP DIVIDER) */}
              <tr
                style={{
                  backgroundColor: '#FFFFFF',
                  borderTop: '2.5px solid #0F172A'
                }}
              >
                <td
                  colSpan={4}
                  style={{
                    padding: '10px 12px',
                    textAlign: 'right',
                    fontSize: '15px',
                    fontWeight: 500,
                    color: '#0F172A',
                    borderRight: '1px solid #CBD5E1'
                  }}
                >
                  Subtotal:
                </td>
                <td
                  style={{
                    padding: '10px 12px',
                    textAlign: 'right',
                    fontSize: '15px',
                    fontWeight: 500,
                    color: '#0F172A',
                    fontVariantNumeric: 'tabular-nums',
                    whiteSpace: 'nowrap'
                  }}
                >
                  {formatInrDecimals(data.subtotal)}
                </td>
              </tr>

              {discountVal > 0 && (
                <tr
                  style={{
                    backgroundColor: '#FFFFFF',
                    borderTop: '1px solid #CBD5E1'
                  }}
                >
                  <td
                    colSpan={4}
                    style={{
                      padding: '10px 12px',
                      textAlign: 'right',
                      fontSize: '15px',
                      fontWeight: 500,
                      color: '#0F172A',
                      borderRight: '1px solid #CBD5E1'
                    }}
                  >
                    Special Discount:
                  </td>
                  <td
                    style={{
                      padding: '10px 12px',
                      textAlign: 'right',
                      fontSize: '15px',
                      fontWeight: 500,
                      color: '#0F172A',
                      fontVariantNumeric: 'tabular-nums',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    -{formatInrDecimals(discountVal)}
                  </td>
                </tr>
              )}

              <tr
                style={{
                  backgroundColor: '#F4F7FA',
                  borderTop: '1px solid #CBD5E1'
                }}
              >
                <td
                  colSpan={4}
                  style={{
                    padding: '10px 12px',
                    textAlign: 'right',
                    fontSize: '15.5px',
                    fontWeight: 800,
                    color: '#0F172A',
                    borderRight: '1px solid #CBD5E1'
                  }}
                >
                  Total Payable:
                </td>
                <td
                  style={{
                    padding: '10px 12px',
                    textAlign: 'right',
                    fontSize: '15.5px',
                    fontWeight: 800,
                    color: '#0F172A',
                    fontVariantNumeric: 'tabular-nums',
                    whiteSpace: 'nowrap'
                  }}
                >
                  {formatInrDecimals(data.totalPayable)}
                </td>
              </tr>

              <tr
                style={{
                  backgroundColor: '#F4F7FA',
                  borderTop: '1px solid #CBD5E1'
                }}
              >
                <td
                  colSpan={4}
                  style={{
                    padding: '10px 12px',
                    textAlign: 'right',
                    fontSize: '15px',
                    fontWeight: 500,
                    color: '#0F172A',
                    borderRight: '1px solid #CBD5E1',
                    fontVariantNumeric: 'tabular-nums'
                  }}
                >
                  Paid Amount: {formatInrDecimals(data.paidAmount)}
                </td>
                <td
                  style={{
                    padding: '10px 10px',
                    textAlign: 'right',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    color: '#0F172A',
                    whiteSpace: 'nowrap'
                  }}
                >
                  {paidTag}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* FLUSH BOTTOM-RIGHT DUE / BALANCE SPLIT CELL */}
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'flex-end'
          }}
        >
          {/* Right: Attached Due / Balance Split Box aligned exactly with Amount column */}
          <div
            style={{
              display: 'flex',
              marginTop: '-1.5px',
              flexShrink: 0
            }}
          >
            <div
              style={{
                backgroundColor: '#F4F7FA',
                border: '1.5px solid #CBD5E1',
                borderRight: '1px solid #CBD5E1',
                borderBottomLeftRadius: '10px',
                padding: '10px 14px',
                fontSize: '15px',
                fontWeight: 500,
                color: '#0F172A',
                whiteSpace: 'nowrap'
              }}
            >
              Due / Balance:
            </div>
            <div
              style={{
                width: '121.5px',
                boxSizing: 'border-box',
                backgroundColor: '#F4F7FA',
                border: '1.5px solid #CBD5E1',
                borderLeft: 'none',
                borderBottomRightRadius: '10px',
                padding: '10px 12px',
                textAlign: 'right',
                fontSize: '14.5px',
                fontWeight: 800,
                color: data.balanceDue > 0 ? '#BE123C' : '#0F172A',
                fontVariantNumeric: 'tabular-nums',
                whiteSpace: 'nowrap'
              }}
            >
              {data.balanceDue <= 0 ? '₹0.00 (NIL)' : formatInrDecimals(data.balanceDue)}
            </div>
          </div>
        </div>

        {/* 4. BOTTOM PAYMENT QR & SIMPLE TEXT SIGNATURE ROW */}
        <div
          style={{
            marginTop: '12px',
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            gap: '24px',
            minHeight: qrSrc ? '110px' : '72px'
          }}
        >
          {/* Left Side: Owner Uploaded UPI QR Box + Pending Due + Plain UPI ID (No raw upi:// links) */}
          {qrSrc ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              <div
                style={{
                  width: '112px',
                  height: '112px',
                  backgroundColor: '#FFFFFF',
                  border: '2px solid #CBD5E1',
                  borderRadius: '12px',
                  padding: '6px',
                  boxSizing: 'border-box',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                  flexShrink: 0
                }}
              >
                <img
                  src={qrSrc}
                  alt="Scan to Pay UPI QR"
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'contain',
                    display: 'block'
                  }}
                />
              </div>
              <div>
                <div
                  style={{
                    fontSize: '14.5px',
                    fontWeight: 800,
                    color: '#0F172A',
                    lineHeight: 1.24,
                    letterSpacing: '0.01em',
                    textTransform: 'uppercase'
                  }}
                >
                  SCAN TO PAY / VERIFY
                </div>
                {data.balanceDue > 0 && (
                  <div
                    style={{
                      fontSize: '13.5px',
                      fontWeight: 800,
                      color: '#BE123C',
                      marginTop: '4px',
                      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace'
                    }}
                  >
                    Pending Due: {formatInrDecimals(data.balanceDue)}
                  </div>
                )}
                {shop.upiId && (
                  <div
                    style={{
                      fontSize: '11.5px',
                      color: '#334155',
                      fontWeight: 700,
                      marginTop: '3px',
                      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace'
                    }}
                  >
                    UPI: {shop.upiId}
                  </div>
                )}
                <div
                  style={{
                    fontSize: '10.5px',
                    color: '#64748B',
                    fontWeight: 600,
                    marginTop: '2px'
                  }}
                >
                  {branding.authorizedSignatureName || shop.shopName || 'Shivaji Mobile'}
                </div>
              </div>
            </div>
          ) : shop.upiId && data.balanceDue > 0 ? (
            <div
              style={{
                backgroundColor: '#FFFFFF',
                border: '1.5px solid #CBD5E1',
                borderRadius: '10px',
                padding: '10px 14px'
              }}
            >
              <div
                style={{
                  fontSize: '11.5px',
                  fontWeight: 800,
                  color: '#0F172A',
                  textTransform: 'uppercase',
                  letterSpacing: '0.02em'
                }}
              >
                UPI PAYMENT DETAILS
              </div>
              <div
                style={{
                  fontSize: '13px',
                  fontWeight: 800,
                  color: '#BE123C',
                  marginTop: '3px',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace'
                }}
              >
                Pending Due: {formatInrDecimals(data.balanceDue)}
              </div>
              <div
                style={{
                  fontSize: '11.5px',
                  color: '#334155',
                  fontWeight: 700,
                  marginTop: '2px',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace'
                }}
              >
                UPI: {shop.upiId}
              </div>
            </div>
          ) : (
            <div />
          )}

          {/* Right Side: Clean Simple Bold Text Signature (No stamps or cursive clipart) */}
          <div
            style={{
              textAlign: 'center',
              minWidth: '220px',
              marginLeft: 'auto'
            }}
          >
            <div
              style={{
                fontSize: '20px',
                fontWeight: 800,
                color: '#0F172A',
                letterSpacing: '0.01em',
                marginBottom: '8px',
                lineHeight: 1.2
              }}
            >
              {signatureName}
            </div>
            <div
              style={{
                borderTop: '1.5px solid #94A3B8',
                paddingTop: '6px',
                fontSize: '12px',
                fontWeight: 600,
                color: '#0F172A',
                letterSpacing: '0.02em',
                textTransform: 'uppercase'
              }}
            >
              {shopTitle} - AUTHORIZED
            </div>
          </div>
        </div>

        {/* 5. BOTTOM FOOTER DIVIDER & SMART CONDITIONAL NOTE */}
        <div
          style={{
            marginTop: '18px',
            borderTop: '1.5px solid #CBD5E1',
            paddingTop: '13px',
            textAlign: 'center',
            lineHeight: 1.5
          }}
        >
          {hasAnyItemWarranty && (
            <div
              style={{
                fontSize: '13px',
                fontWeight: 600,
                color: '#047857',
                marginBottom: '4px'
              }}
            >
              Please show this bill for warranty claim on eligible items above.
            </div>
          )}
          <div
            style={{
              fontStyle: 'italic',
              fontSize: '14px',
              fontWeight: 500,
              color: '#0F172A'
            }}
          >
            {thankYouLine}
          </div>
          <div
            style={{
              fontSize: '12.5px',
              fontWeight: 600,
              color: '#475569',
              marginTop: '3px'
            }}
          >
            Follow us on Instagram: {instaHandle}
          </div>
        </div>
      </div>
    </div>
  );

  if (offscreen) {
    return (
      <div
        aria-hidden="true"
        style={{
          position: 'fixed',
          left: '-9999px',
          top: '0px',
          width: '720px',
          pointerEvents: 'none',
          opacity: 1,
          zIndex: -1
        }}
      >
        {cardElement}
      </div>
    );
  }

  return cardElement;
};
