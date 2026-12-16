import React from 'react';
import {
  DEFAULT_SHOP_BRANDING,
  FrpRecord,
  ShopBrandingSettings
} from '../types';
import { DEFAULT_MASTER_LOGO_SRC } from './BrandedReceiptCard';
import {
  formatCounterDateTime,
  getHindiLegalUndertaking
} from '../services/frpLocalAssets';
import {
  getDriveDisplayImageUrl,
  getDriveFallbackImageUrl
} from '../services/frpDriveSync';
import { maskAadhaar, maskIdNumber, maskImei, maskMobile } from '../utils/security';

interface LegalUndertakingSlipCardProps {
  id?: string;
  record: FrpRecord;
  livePhotoUrl?: string;
  signatureDataUrl?: string;
  masked?: boolean;
  brandingSettings?: ShopBrandingSettings;
  ownershipProofLabel: string;
  offscreen?: boolean;
}

function formatContactNumber(raw?: string, masked?: boolean): string {
  const clean = (raw || '').trim();
  if (!clean) return 'Not Provided';
  if (masked) return maskMobile(clean);
  const digits = clean.replace(/\D/g, '');
  if (digits.length === 10) return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return clean;
}

function formatIdProofDisplay(record: FrpRecord, masked?: boolean): string {
  const aadhar = (record.customerAadhar || '').trim();
  const idNum = (record.idProofNumber || '').trim();
  const proofType = record.idProofType || 'Aadhaar Card';

  if (proofType === 'No ID (Shop Dealer)' && !aadhar && !idNum) {
    return 'No ID (Shop Dealer Indemnity)';
  }
  if (aadhar) {
    return `Aadhaar: ${masked ? maskAadhaar(aadhar) : aadhar}`;
  }
  if (idNum) {
    return `${proofType}: ${masked ? maskIdNumber(idNum) : idNum}`;
  }
  if (record.customerType === 'other_shop') {
    return 'No ID (Shop Dealer Indemnity)';
  }
  return 'Not Provided (Self Undertaking)';
}

function resolveDisplayPersonName(record: FrpRecord): string {
  if (record.customerType === 'other_shop') {
    const shop = (record.shopName || '').trim();
    const keeper = (record.shopkeeperName || '').trim();
    const cust = (record.customerName || '').trim();
    if (shop && keeper && shop.toLowerCase() !== keeper.toLowerCase()) {
      return `${keeper} (${shop})`;
    }
    if (shop && cust && shop.toLowerCase() !== cust.toLowerCase()) {
      return `${cust} — ${shop}`;
    }
    return keeper || shop || cust || 'Shop Dealer';
  }
  return (record.customerName || 'Walk-in Customer').trim();
}

/**
 * Branded 'Police & Cyber Safety Legal Undertaking & Service Slip' HD PNG card (`720px` fixed width),
 * styled to match the bordered Shivaji Mobile receipt card for sharp 3x PNG export, WhatsApp share,
 * and automatic Google Drive archival.
 */
export const LegalUndertakingSlipCard: React.FC<LegalUndertakingSlipCardProps> = ({
  id = 'shivaji-legal-undertaking-slip',
  record,
  livePhotoUrl,
  signatureDataUrl,
  masked = false,
  brandingSettings,
  ownershipProofLabel,
  offscreen = false
}) => {
  const branding = { ...DEFAULT_SHOP_BRANDING, ...(brandingSettings || {}) };
  const hasCustomLogo = Boolean((branding.customLogoDataUrl || '').trim());
  const logoSrc = hasCustomLogo ? branding.customLogoDataUrl : DEFAULT_MASTER_LOGO_SRC;

  const legal = getHindiLegalUndertaking(record.customerType);
  const displayPersonName = resolveDisplayPersonName(record);
  const primaryContact =
    record.customerType === 'other_shop'
      ? record.shopkeeperMobile || record.customerMobile
      : record.customerMobile;
  const formattedDateTime = formatCounterDateTime(record.date);
  const displayImei1 = record.imei1
    ? masked
      ? maskImei(record.imei1)
      : record.imei1
    : 'N/A';
  const displayImei2 = record.imei2
    ? masked
      ? maskImei(record.imei2)
      : record.imei2
    : 'N/A';

  const resolvedPhotoSrc = livePhotoUrl
    ? getDriveDisplayImageUrl(livePhotoUrl)
    : '';
  const verifiedByName = (record.verifiedBy || branding.authorizedSignatureName || 'Shivaji Mobile').trim();

  const detailRows: { label: string; value: string; mono?: boolean; highlight?: boolean }[] = [
    {
      label: record.customerType === 'other_shop' ? 'Dealer / Shop Name:' : 'Customer Name:',
      value: displayPersonName
    },
    {
      label: 'Contact No:',
      value: formatContactNumber(primaryContact, masked),
      mono: true
    },
    {
      label: 'ID / Aadhaar No:',
      value: formatIdProofDisplay(record, masked),
      mono: true
    },
    {
      label: 'Ownership / Doc Proof:',
      value:
        record.documentProofType && record.documentProofType !== 'No'
          ? `${record.documentProofType} — ${ownershipProofLabel}`
          : record.documentProofType === 'No'
          ? 'No Document Provided (Self Undertaking)'
          : ownershipProofLabel
    },
    {
      label: 'Brand & Model:',
      value: `${record.mobileBrand} ${record.modelName}`.trim()
    },
    {
      label: 'IMEI 1:',
      value: displayImei1,
      mono: true
    },
    {
      label: 'IMEI 2:',
      value: displayImei2,
      mono: true
    },
    {
      label: 'Work Type:',
      value: record.workType || 'FRP Unlock'
    },
    {
      label: 'Service Charge:',
      value: `₹${(Number(record.charge) || 0).toLocaleString('en-IN')} (${record.paymentMode || 'Cash'})`,
      mono: true,
      highlight: true
    }
  ];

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
      {/* CENTERED PURE WHITE ROUNDED-3XL SLIP CARD */}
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
        {/* 1. TOP HEADER (OFFICIAL ROUND LOGO + TITLE + SUBTITLE + NAVY PILL BADGE + JOB ID & DATE — NO ADDRESS/PHONE HERE) */}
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
              SHIVAJI MOBILE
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

        {/* Dark Navy Pill Badge */}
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
              fontSize: '16.5px',
              fontWeight: 800,
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
              lineHeight: 1.2
            }}
          >
            POLICE &amp; CYBER SAFETY UNDERTAKING SLIP
          </div>
        </div>

        {/* Job ID & Date/Time Line */}
        <div
          style={{
            textAlign: 'center',
            marginTop: '10px',
            fontSize: '13.5px',
            fontWeight: 600,
            color: '#334155',
            fontVariantNumeric: 'tabular-nums'
          }}
        >
          Job ID: <span style={{ fontWeight: 800, color: '#0F172A' }}>{record.tokenNo}</span>
          <span style={{ margin: '0 10px', color: '#94A3B8' }}>|</span>
          Date &amp; Time:{' '}
          <span style={{ fontWeight: 800, color: '#0F172A' }}>{formattedDateTime}</span>
        </div>

        {/* 2. UPPER SPLIT CARD (LEFT: LIVE PHOTO WITH TIMESTAMP, RIGHT: STRUCTURED DETAILS) */}
        <div
          style={{
            marginTop: '16px',
            backgroundColor: '#F4F7FA',
            border: '1.5px solid #CBD5E1',
            borderRadius: '16px',
            padding: '16px 18px',
            display: 'flex',
            alignItems: 'stretch',
            gap: '18px'
          }}
        >
          {/* Left: Live Photo Column */}
          <div
            style={{
              width: '184px',
              flexShrink: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'flex-start'
            }}
          >
            <div
              style={{
                width: '184px',
                height: '220px',
                borderRadius: '12px',
                overflow: 'hidden',
                border: '2px solid #94A3B8',
                backgroundColor: '#0F172A',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              {resolvedPhotoSrc ? (
                <img
                  src={resolvedPhotoSrc}
                  alt={legal.photoTitle}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    const fallback = getDriveFallbackImageUrl(livePhotoUrl);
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
              ) : (
                <div
                  style={{
                    padding: '14px',
                    textAlign: 'center',
                    color: '#94A3B8'
                  }}
                >
                  <svg
                    width="48"
                    height="48"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#64748B"
                    strokeWidth="1.6"
                    style={{ margin: '0 auto 8px auto', display: 'block' }}
                  >
                    <circle cx="12" cy="8" r="4" />
                    <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
                  </svg>
                  <div style={{ fontSize: '11px', fontWeight: 700, color: '#CBD5E1' }}>
                    LIVE PHOTO
                  </div>
                  <div style={{ fontSize: '10px', color: '#94A3B8', marginTop: '2px' }}>
                    Not Attached
                  </div>
                </div>
              )}
            </div>

            <div
              style={{
                marginTop: '7px',
                fontSize: '10.5px',
                fontWeight: 800,
                color: record.customerType === 'other_shop' ? '#7C3AED' : '#0F766E',
                letterSpacing: '0.05em',
                textTransform: 'uppercase',
                textAlign: 'center'
              }}
            >
              {legal.photoTitle}
            </div>
            <div
              style={{
                fontSize: '10px',
                fontWeight: 600,
                color: '#64748B',
                marginTop: '2px',
                textAlign: 'center'
              }}
            >
              {record.customerType === 'other_shop' ? 'Other Shop / Dealer' : 'Direct Customer'}
            </div>
          </div>

          {/* Right: Structured Details Table */}
          <div
            style={{
              flex: 1,
              minWidth: 0,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
              gap: '6px'
            }}
          >
            {detailRows.map((row) => (
              <div
                key={row.label}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '132px 1fr',
                  columnGap: '8px',
                  alignItems: 'baseline',
                  borderBottom: '1px dashed #DBE3EC',
                  paddingBottom: '5px',
                  fontSize: '13.5px',
                  lineHeight: 1.32
                }}
              >
                <div style={{ color: '#475569', fontWeight: 600 }}>{row.label}</div>
                <div
                  style={{
                    color: row.highlight ? '#047857' : '#0F172A',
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

        {/* 3. MIDDLE BOX: FULL HINDI LEGAL DECLARATION */}
        <div
          style={{
            marginTop: '16px',
            backgroundColor: record.customerType === 'other_shop' ? '#FAF5FF' : '#FFFDF5',
            border:
              record.customerType === 'other_shop'
                ? '1.5px solid #C4B5FD'
                : '1.5px solid #CBD5E1',
            borderRadius: '14px',
            padding: '14px 18px'
          }}
        >
          <div
            style={{
              textAlign: 'center',
              fontSize: '13.5px',
              fontWeight: 800,
              color: '#0F172A',
              marginBottom: '6px',
              letterSpacing: '0.01em'
            }}
          >
            {legal.headingHindi}
            <div
              style={{
                fontSize: '10.5px',
                fontWeight: 700,
                color: record.customerType === 'other_shop' ? '#6D28D9' : '#475569',
                letterSpacing: '0.06em',
                marginTop: '2px'
              }}
            >
              {legal.headingEnglish}
            </div>
          </div>

          <p
            style={{
              margin: 0,
              fontSize: '13.5px',
              lineHeight: 1.6,
              color: '#0F172A',
              fontWeight: 500,
              textAlign: 'justify'
            }}
          >
            &ldquo;{legal.bodyHindi}&rdquo;
          </p>
        </div>

        {/* 4. SIGNATURE ROW: LEFT TOUCH SIGNATURE, RIGHT CIRCULAR AUTHORIZED STAMP + VERIFIED BY */}
        <div
          style={{
            marginTop: '18px',
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            gap: '24px',
            paddingLeft: '8px',
            paddingRight: '8px'
          }}
        >
          {/* Left: Rendered Touch Signature */}
          <div style={{ width: '250px', textAlign: 'center' }}>
            <div
              style={{
                height: '86px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: '4px'
              }}
            >
              {signatureDataUrl ? (
                <img
                  src={signatureDataUrl}
                  alt={legal.signerLabel}
                  style={{
                    maxWidth: '230px',
                    maxHeight: '82px',
                    objectFit: 'contain',
                    display: 'block'
                  }}
                />
              ) : (
                <span
                  style={{
                    fontSize: '11.5px',
                    color: '#94A3B8',
                    fontStyle: 'italic'
                  }}
                >
                  (Signed / Accepted at Counter)
                </span>
              )}
            </div>
            <div
              style={{
                borderTop: '1.5px solid #475569',
                paddingTop: '6px',
                fontSize: '12px',
                fontWeight: 800,
                color: '#0F172A',
                textTransform: 'uppercase',
                letterSpacing: '0.02em'
              }}
            >
              {legal.signerLabel}
            </div>
            <div
              style={{
                fontSize: '11px',
                fontWeight: 600,
                color: '#475569',
                marginTop: '2px'
              }}
            >
              {displayPersonName}
            </div>
          </div>

          {/* Right: Circular SHIVAJI MOBILE - AUTHORIZED Stamp + Verified By */}
          <div
            style={{
              width: '260px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center'
            }}
          >
            {/* Circular Official Stamp SVG */}
            <svg
              width="102"
              height="102"
              viewBox="0 0 120 120"
              xmlns="http://www.w3.org/2000/svg"
              style={{ display: 'block', marginBottom: '4px' }}
            >
              <defs>
                <path
                  id={`${id}_topArc`}
                  d="M 18,60 A 42,42 0 1,1 102,60"
                  fill="none"
                />
                <path
                  id={`${id}_botArc`}
                  d="M 102,60 A 42,42 0 1,1 18,60"
                  fill="none"
                />
              </defs>
              {/* Outer & Inner Rings */}
              <circle cx="60" cy="60" r="56" fill="none" stroke="#1E3A8A" strokeWidth="3.2" />
              <circle cx="60" cy="60" r="51" fill="none" stroke="#1E3A8A" strokeWidth="1.2" strokeDasharray="3 2" />
              <circle cx="60" cy="60" r="33" fill="none" stroke="#1E3A8A" strokeWidth="1.8" />
              {/* Top curved text */}
              <text
                fill="#1E3A8A"
                fontSize="11.2"
                fontWeight="900"
                letterSpacing="1.4"
              >
                <textPath href={`#${id}_topArc`} startOffset="50%" textAnchor="middle">
                  SHIVAJI MOBILE
                </textPath>
              </text>
              {/* Bottom curved text */}
              <text
                fill="#1E3A8A"
                fontSize="10.2"
                fontWeight="800"
                letterSpacing="1.6"
              >
                <textPath href={`#${id}_botArc`} startOffset="50%" textAnchor="middle">
                  ★ AUTHORIZED ★
                </textPath>
              </text>
              {/* Center Badge */}
              <text
                x="60"
                y="56"
                textAnchor="middle"
                fill="#EA580C"
                fontSize="12"
                fontWeight="900"
                letterSpacing="0.8"
              >
                VERIFIED
              </text>
              <text
                x="60"
                y="70"
                textAnchor="middle"
                fill="#1E3A8A"
                fontSize="8.5"
                fontWeight="800"
                letterSpacing="0.8"
              >
                BAGDONA
              </text>
            </svg>

            <div
              style={{
                borderTop: '1.5px solid #475569',
                width: '100%',
                paddingTop: '6px',
                fontSize: '12px',
                fontWeight: 800,
                color: '#0F172A',
                letterSpacing: '0.02em'
              }}
            >
              Verified By: <span style={{ color: '#0F766E' }}>{verifiedByName}</span>
            </div>
            <div
              style={{
                fontSize: '10.5px',
                fontWeight: 700,
                color: '#475569',
                marginTop: '2px',
                textTransform: 'uppercase'
              }}
            >
              SHIVAJI MOBILE - AUTHORIZED
            </div>
          </div>
        </div>

        {/* 5. BOTTOM FOOTER (SHOP ADDRESS + CONTACT NUMBERS + ITALICIZED LEGAL NOTE) */}
        <div
          style={{
            marginTop: '18px',
            borderTop: '1.5px solid #CBD5E1',
            paddingTop: '12px',
            textAlign: 'center',
            lineHeight: 1.45
          }}
        >
          <div
            style={{
              fontSize: '13.5px',
              fontWeight: 700,
              color: '#0F172A'
            }}
          >
            Chhatarpur Chowk, Main Road, Bagdona (Opp. Apna Kirana Store)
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
            Mob: 8602574418, 9926557638
          </div>
          <div
            style={{
              marginTop: '6px',
              fontSize: '11.5px',
              fontStyle: 'italic',
              fontWeight: 500,
              color: '#475569'
            }}
          >
            Note: This digital undertaking record is preserved for Cyber Police &amp; legal verification purposes.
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
