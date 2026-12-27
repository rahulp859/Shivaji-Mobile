import React from 'react';
import {
  DEFAULT_SHOP_BRANDING,
  DEFAULT_SHOP_PROFILE,
  FrpRecord,
  ShopBrandingSettings,
  ShopProfile
} from '../types';
import { DEFAULT_MASTER_LOGO_SRC } from './BrandedReceiptCard';
import { formatCounterDateTime } from '../services/frpLocalAssets';
import {
  getDriveDisplayImageUrl,
  getDriveFallbackImageUrl
} from '../services/frpDriveSync';

interface FrpServiceReceiptCardProps {
  id?: string;
  record: FrpRecord;
  /** Strictly pass ONLY a dedicated captured/uploaded customer/dealer live photo — NEVER document proofs. */
  livePhotoUrl?: string;
  documentProofLabel: string;
  technicalNotes?: string;
  dealerLedgerBalance?: number | null;
  shopProfile?: ShopProfile;
  brandingSettings?: ShopBrandingSettings;
  offscreen?: boolean;
}

function formatContactNumber(raw?: string): string {
  const clean = (raw || '').trim();
  if (!clean) return '';
  const digits = clean.replace(/\D/g, '');
  if (digits.length === 10) return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return clean;
}

function resolveDealerDisplay(record: FrpRecord): string {
  const shop = (record.shopName || '').trim();
  const keeper = (record.shopkeeperName || '').trim();
  const keeperMobile = formatContactNumber(record.shopkeeperMobile);
  let base = '';
  if (shop && keeper && shop.toLowerCase() !== keeper.toLowerCase()) {
    base = `${shop} (${keeper})`;
  } else {
    base = shop || keeper || (record.customerName || '').trim() || 'Shop Dealer';
  }
  return keeperMobile ? `${base} • ${keeperMobile}` : base;
}

function resolveCustomerDetailsDisplay(record: FrpRecord): string | null {
  const custName = (record.customerName || '').trim();
  const custMobile = formatContactNumber(record.customerMobile);
  const dealerShop = (record.shopName || '').trim().toLowerCase();
  const dealerKeeper = (record.shopkeeperName || '').trim().toLowerCase();
  const dealerMobile = (record.shopkeeperMobile || '').replace(/\D/g, '').slice(-10);
  const custMobileDigits = (record.customerMobile || '').replace(/\D/g, '').slice(-10);

  if (record.customerType === 'other_shop') {
    const hasDistinctName =
      Boolean(custName) &&
      custName.toLowerCase() !== 'shop dealer' &&
      custName.toLowerCase() !== dealerShop &&
      custName.toLowerCase() !== dealerKeeper;
    const hasDistinctMobile = Boolean(custMobile) && custMobileDigits !== dealerMobile;

    if (!hasDistinctName && !hasDistinctMobile) {
      return null;
    }
    if (hasDistinctName && custMobile) {
      return `${custName} • ${custMobile}`;
    }
    return hasDistinctName ? custName : custMobile;
  }

  const fallbackName = custName || 'Walk-in Customer';
  return custMobile ? `${fallbackName} • ${custMobile}` : fallbackName;
}

/**
 * Clean, crisp 720px Shivaji Mobile FRP / Software Receipt Template.
 * Designed especially for 'Other Shop / Dealer' mode (and clean WhatsApp image bills):
 * - Header & official round logo
 * - Job/Token ID & Date
 * - Dealer Name, Customer Name & Mobile (when filled)
 * - Phone Model, IMEI 1 & 2, Work Type, Document Proof Given status
 * - Amount & Payment Status
 * - Optional Customer Photo ONLY if a dedicated customer photo exists (zero blank frames)
 */
export const FrpServiceReceiptCard: React.FC<FrpServiceReceiptCardProps> = ({
  id = 'shivaji-frp-service-receipt',
  record,
  livePhotoUrl,
  documentProofLabel,
  technicalNotes,
  dealerLedgerBalance = null,
  shopProfile,
  brandingSettings,
  offscreen = false
}) => {
  const branding = { ...DEFAULT_SHOP_BRANDING, ...(brandingSettings || {}) };
  const resolvedProfile = { ...DEFAULT_SHOP_PROFILE, ...(shopProfile || {}) };
  const hasCustomLogo = Boolean((branding.customLogoDataUrl || '').trim());
  const logoSrc = hasCustomLogo ? branding.customLogoDataUrl : DEFAULT_MASTER_LOGO_SRC;

  const isDealer = record.customerType === 'other_shop';
  const isPendingUdhaar = record.paymentMode === 'Pending';
  const formattedDateTime = formatCounterDateTime(record.date);
  const resolvedPhotoSrc = livePhotoUrl ? getDriveDisplayImageUrl(livePhotoUrl) : '';
  const customerDetailsValue = resolveCustomerDetailsDisplay(record);
  const resolvedTechnicalNotes = (
    technicalNotes ??
    record.technicianNotes ??
    (record as FrpRecord & { technicalNotes?: string; notes?: string }).technicalNotes ??
    (record as FrpRecord & { technicalNotes?: string; notes?: string }).notes ??
    ''
  ).trim();

  const detailRows: { label: string; value: string; mono?: boolean }[] = [];

  if (isDealer) {
    detailRows.push({
      label: 'Dealer Name:',
      value: resolveDealerDisplay(record)
    });
    if (customerDetailsValue) {
      detailRows.push({
        label: 'Customer Name & Mob:',
        value: customerDetailsValue
      });
    }
  } else {
    detailRows.push({
      label: 'Customer Name & Mob:',
      value: customerDetailsValue || record.customerName || 'Walk-in Customer'
    });
  }

  detailRows.push(
    {
      label: 'Phone Model:',
      value: `${record.mobileBrand} ${record.modelName}`.trim()
    },
    {
      label: 'IMEI 1:',
      value: (record.imei1 || '').trim() || 'N/A',
      mono: true
    },
    {
      label: 'IMEI 2:',
      value: (record.imei2 || '').trim() || 'N/A',
      mono: true
    },
    {
      label: 'Work Type:',
      value: record.workType || 'FRP Unlock'
    },
    {
      label: 'Document Proof Given:',
      value: documentProofLabel || record.documentProofType || 'No'
    }
  );

  const cardElement = (
    <div
      id={id}
      style={{
        width: '720px',
        backgroundColor: '#F7F5F0',
        padding: '26px',
        boxSizing: 'border-box',
        color: '#0F172A',
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans Devanagari", "Helvetica Neue", Arial, sans-serif',
        WebkitFontSmoothing: 'antialiased'
      }}
    >
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '24px',
          border: '1.5px solid #E5E0D5',
          boxShadow:
            '0 18px 40px -10px rgba(15, 23, 42, 0.14), 0 4px 12px -2px rgba(15, 23, 42, 0.06)',
          padding: '26px 28px 22px 28px',
          boxSizing: 'border-box'
        }}
      >
        {/* 1. HEADER: OFFICIAL ROUND LOGO + SHIVAJI MOBILE TITLE */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '16px'
          }}
        >
          <div
            style={{
              width: '74px',
              height: '74px',
              borderRadius: hasCustomLogo ? '14px' : '9999px',
              overflow: 'hidden',
              backgroundColor: '#FFFFFF',
              flexShrink: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: hasCustomLogo ? '1px solid #E2E8F0' : '2px solid #F97316'
            }}
          >
            <img
              src={logoSrc}
              alt="Shivaji Mobile Logo"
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
                transform: hasCustomLogo ? 'none' : 'scale(1.05)',
                display: 'block'
              }}
            />
          </div>

          <div style={{ textAlign: 'left' }}>
            <div
              style={{
                fontSize: '34px',
                fontWeight: 900,
                color: '#0F172A',
                lineHeight: 1.04,
                letterSpacing: '0.02em'
              }}
            >
              {(resolvedProfile.shopName || 'SHIVAJI MOBILE').toUpperCase()}
            </div>
            <div
              style={{
                fontSize: '13.5px',
                fontWeight: 800,
                color: '#EA580C',
                marginTop: '4px',
                letterSpacing: '0.14em',
                textTransform: 'uppercase'
              }}
            >
              REPAIR | ACCESSORIES | SOFTWARE
            </div>
          </div>
        </div>

        {/* Receipt Badge */}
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
              padding: '8px 24px',
              borderRadius: '12px',
              fontSize: '15.5px',
              fontWeight: 800,
              letterSpacing: '0.05em',
              textTransform: 'uppercase',
              lineHeight: 1.2
            }}
          >
            {isDealer ? 'DEALER SERVICE & UNLOCK RECEIPT' : 'SOFTWARE & UNLOCK RECEIPT'}
          </div>
        </div>

        {/* Job / Token ID & Date */}
        <div
          style={{
            textAlign: 'center',
            marginTop: '11px',
            fontSize: '13.5px',
            fontWeight: 600,
            color: '#334155',
            fontVariantNumeric: 'tabular-nums'
          }}
        >
          Job ID: <span style={{ fontWeight: 800, color: '#0F172A' }}>{record.tokenNo}</span>
          <span style={{ margin: '0 10px', color: '#94A3B8' }}>|</span>
          Date: <span style={{ fontWeight: 800, color: '#0F172A' }}>{formattedDateTime}</span>
        </div>

        {/* 2. DETAILS BOX (+ OPTIONAL CUSTOMER PHOTO ONLY IF EXPLICITLY CAPTURED/UPLOADED) */}
        <div
          style={{
            marginTop: '16px',
            backgroundColor: '#F4F7FA',
            border: '1.5px solid #CBD5E1',
            borderRadius: '16px',
            padding: '18px 20px',
            display: 'flex',
            alignItems: 'stretch',
            gap: '18px'
          }}
        >
          {resolvedPhotoSrc && (
            <div
              style={{
                width: '164px',
                flexShrink: 0,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'flex-start'
              }}
            >
              <div
                style={{
                  width: '164px',
                  height: '196px',
                  borderRadius: '12px',
                  overflow: 'hidden',
                  border: '2px solid #94A3B8',
                  backgroundColor: '#0F172A',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                <img
                  src={resolvedPhotoSrc}
                  alt="Customer Photo"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    const fallback = getDriveFallbackImageUrl(livePhotoUrl || '');
                    if (fallback && e.currentTarget.src !== fallback) {
                      e.currentTarget.src = fallback;
                    }
                  }}
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    display: 'block'
                  }}
                />
              </div>
              <div
                style={{
                  marginTop: '6px',
                  fontSize: '10px',
                  fontWeight: 800,
                  color: '#475569',
                  letterSpacing: '0.05em',
                  textTransform: 'uppercase',
                  textAlign: 'center'
                }}
              >
                Customer Photo
              </div>
            </div>
          )}

          {/* Clean Key-Value Rows */}
          <div
            style={{
              flex: 1,
              minWidth: 0,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
              gap: '8px'
            }}
          >
            {detailRows.map((row) => (
              <div
                key={row.label}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '168px 1fr',
                  columnGap: '10px',
                  alignItems: 'baseline',
                  borderBottom: '1px dashed #DBE3EC',
                  paddingBottom: '6px',
                  fontSize: '14px',
                  lineHeight: 1.35
                }}
              >
                <div style={{ color: '#475569', fontWeight: 600 }}>{row.label}</div>
                <div
                  style={{
                    color: '#0F172A',
                    fontWeight: 800,
                    fontFamily: row.mono
                      ? 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'
                      : 'inherit',
                    fontVariantNumeric: 'tabular-nums',
                    wordBreak: 'break-word'
                  }}
                >
                  {row.value}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Optional Technical Notes (shown only when non-empty) */}
        {resolvedTechnicalNotes && (
          <div
            style={{
              marginTop: '12px',
              backgroundColor: '#F8FAFC',
              border: '1px dashed #CBD5E1',
              borderRadius: '12px',
              padding: '10px 14px',
              fontSize: '12.5px',
              lineHeight: 1.45
            }}
          >
            <div
              style={{
                fontSize: '10.5px',
                fontWeight: 700,
                color: '#64748B',
                letterSpacing: '0.04em',
                textTransform: 'uppercase',
                marginBottom: '2px'
              }}
            >
              Technical Notes:
            </div>
            <div
              style={{
                color: '#1E293B',
                fontWeight: 600,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word'
              }}
            >
              {resolvedTechnicalNotes}
            </div>
          </div>
        )}

        {/* 3. AMOUNT & PAYMENT STATUS SUMMARY BAR */}
        <div
          style={{
            marginTop: '14px',
            backgroundColor: '#F8FAFC',
            border: '1.5px solid #CBD5E1',
            borderRadius: '14px',
            padding: '14px 18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '16px'
          }}
        >
          <div>
            <div
              style={{
                fontSize: '11.5px',
                fontWeight: 700,
                color: '#64748B',
                textTransform: 'uppercase',
                letterSpacing: '0.06em'
              }}
            >
              Service Amount
            </div>
            <div
              style={{
                fontSize: '26px',
                fontWeight: 900,
                color: '#047857',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                fontVariantNumeric: 'tabular-nums',
                lineHeight: 1.15,
                marginTop: '2px'
              }}
            >
              ₹{(Number(record.charge) || 0).toLocaleString('en-IN')}
            </div>
          </div>

          <div style={{ textAlign: 'right' }}>
            <div
              style={{
                fontSize: '11.5px',
                fontWeight: 700,
                color: '#64748B',
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                marginBottom: '4px'
              }}
            >
              Payment Status
            </div>
            <div
              style={{
                display: 'inline-block',
                padding: '6px 14px',
                borderRadius: '9999px',
                fontSize: '13px',
                fontWeight: 800,
                backgroundColor: isPendingUdhaar ? '#FEF3C7' : '#D1FAE5',
                color: isPendingUdhaar ? '#92400E' : '#065F46',
                border: isPendingUdhaar ? '1.5px solid #F59E0B' : '1.5px solid #10B981'
              }}
            >
              {isPendingUdhaar ? 'Udhaar (Pending)' : `Paid (${record.paymentMode || 'Cash'})`}
            </div>
            {isDealer && dealerLedgerBalance !== null && dealerLedgerBalance > 0 && (
              <div
                style={{
                  marginTop: '5px',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  color: '#B45309',
                  fontVariantNumeric: 'tabular-nums'
                }}
              >
                Dealer Ledger Balance: ₹{dealerLedgerBalance.toLocaleString('en-IN')} Due
              </div>
            )}
          </div>
        </div>

        {/* 4. FOOTER */}
        <div
          style={{
            marginTop: '16px',
            borderTop: '1.5px solid #CBD5E1',
            paddingTop: '12px',
            textAlign: 'center',
            lineHeight: 1.45
          }}
        >
          <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0F172A' }}>
            {resolvedProfile.address || 'Chhatarpur Chowk, Main Road, Bagdona (Opp. Apna Kirana Store)'}
          </div>
          <div
            style={{
              fontSize: '13.5px',
              fontWeight: 800,
              color: '#0F172A',
              marginTop: '2px',
              fontVariantNumeric: 'tabular-nums'
            }}
          >
            Mob: {resolvedProfile.phone || '8602574418, 9926557638'}
          </div>
          <div
            style={{
              marginTop: '5px',
              fontSize: '11.5px',
              fontWeight: 600,
              color: '#475569'
            }}
          >
            Thank you for visiting {resolvedProfile.shopName || 'Shivaji Mobile'}, {resolvedProfile.city || 'Bagdona'}!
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
