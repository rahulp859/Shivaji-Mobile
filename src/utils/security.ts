/**
 * Data Privacy & Field Masking Utility for Sensitive Customer & Hardware Identifiers
 * Compliant with UIDAI Aadhaar Masking Standards & Hardware Security Best Practices.
 */

export type AppUserRole = 'ADMIN' | 'OWNER' | 'MANAGER' | 'SALES_STAFF' | 'VIEWER';

export interface RolePermissions {
  canViewFullAadhaar: boolean;
  canViewFullImei: boolean;
  canViewFullMobile: boolean;
  canEditFrp: boolean;
  canDeleteFrp: boolean;
  canExportFullCsv: boolean;
  canPrintFullPoliceSlip: boolean;
}

export const ROLE_PERMISSIONS: Record<AppUserRole, RolePermissions> = {
  ADMIN: {
    canViewFullAadhaar: true,
    canViewFullImei: true,
    canViewFullMobile: true,
    canEditFrp: true,
    canDeleteFrp: true,
    canExportFullCsv: true,
    canPrintFullPoliceSlip: true,
  },
  OWNER: {
    canViewFullAadhaar: true,
    canViewFullImei: true,
    canViewFullMobile: true,
    canEditFrp: true,
    canDeleteFrp: true,
    canExportFullCsv: true,
    canPrintFullPoliceSlip: true,
  },
  MANAGER: {
    canViewFullAadhaar: true, // Requires explicit reveal click
    canViewFullImei: true,
    canViewFullMobile: true,
    canEditFrp: true,
    canDeleteFrp: false,
    canExportFullCsv: false,
    canPrintFullPoliceSlip: true,
  },
  SALES_STAFF: {
    canViewFullAadhaar: false, // Masked always: XXXX XXXX 1234
    canViewFullImei: false,    // Last 4 digits only: XXXXXXXXXXXX1234
    canViewFullMobile: true,
    canEditFrp: true,
    canDeleteFrp: false,
    canExportFullCsv: false,
    canPrintFullPoliceSlip: false,
  },
  VIEWER: {
    canViewFullAadhaar: false,
    canViewFullImei: false,
    canViewFullMobile: false,
    canEditFrp: false,
    canDeleteFrp: false,
    canExportFullCsv: false,
    canPrintFullPoliceSlip: false,
  }
};

/**
 * Mask 12-digit Aadhaar number -> XXXX XXXX 1234
 * UIDAI standard masking: first 8 digits hidden, last 4 digits visible
 */
export function maskAadhaar(val?: string): string {
  if (!val) return 'Not Provided';
  const clean = val.replace(/[\s-]/g, '').trim();
  if (clean.length < 4) return 'XXXX XXXX XXXX';
  const last4 = clean.slice(-4);
  return `XXXX XXXX ${last4}`;
}

/**
 * Mask 15-digit IMEI number -> XXXXXXXXXXXX1234
 * Hides first 11 digits, shows last 4 digits for verification
 */
export function maskImei(val?: string): string {
  if (!val) return 'N/A';
  const clean = val.replace(/[\s-]/g, '').trim();
  if (clean.length <= 4) return 'XXXXXXXXXXXX';
  const last4 = clean.slice(-4);
  const maskLength = Math.max(0, clean.length - 4);
  return `${'X'.repeat(maskLength)}${last4}`;
}

/**
 * Mask 10-digit Indian Mobile Number -> 98XXXXXX42
 * Shows first 2 digits and last 2 digits for recognition while protecting privacy
 */
export function maskMobile(val?: string): string {
  if (!val) return 'N/A';
  const clean = val.replace(/[\s-+]/g, '').trim();
  if (clean.length < 6) return 'XXXXXX';
  if (clean.length === 10) {
    return `${clean.slice(0, 2)}XXXXXX${clean.slice(-2)}`;
  }
  // Generic phone
  const first2 = clean.slice(0, 2);
  const last2 = clean.slice(-2);
  return `${first2}${'X'.repeat(Math.max(2, clean.length - 4))}${last2}`;
}

/**
 * Mask Government ID proof (DL, Voter ID, PAN, Passport) -> XXXXXX1234
 */
export function maskIdNumber(val?: string): string {
  if (!val) return 'N/A';
  const clean = val.trim();
  if (clean.length <= 4) return 'XXXX';
  const last4 = clean.slice(-4);
  const maskLength = Math.max(2, clean.length - 4);
  return `${'X'.repeat(maskLength)}${last4}`;
}

/**
 * Auto-Hide Reveal Timer duration in seconds
 */
export const AUTO_HIDE_SECONDS = 10;

/**
 * Strictly escape dynamic text before inserting into HTML print templates
 * Prevents script injection and layout breakage from special characters.
 */
export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/`/g, '&#96;');
}

// Strips null bytes, unsafe ASCII control characters, and Unicode BiDi spoofing characters
const UNSAFE_CONTROL_AND_BIDI_REGEX = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g;
const FORMULA_INJECTION_PREFIX_REGEX = /^[=+\-@\t\r]/;

/**
 * Clean general text input by stripping control/BiDi characters and bounding length.
 */
export function sanitizeTextInput(value: unknown, maxLen: number = 500): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/\r\n?/g, '\n')
    .replace(UNSAFE_CONTROL_AND_BIDI_REGEX, '')
    .trim()
    .slice(0, maxLen);
}

/**
 * Sanitize dynamic text before including it in WhatsApp messages or wa.me share URLs.
 */
export function sanitizeWhatsAppText(value: unknown, maxLen: number = 3500): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/\r\n?/g, '\n')
    .replace(UNSAFE_CONTROL_AND_BIDI_REGEX, '')
    .slice(0, maxLen);
}

/**
 * Sanitize text sent to Google Sheets or CSV exports:
 * strips control/BiDi characters, collapses line breaks, and neutralizes
 * spreadsheet formula injection (=, +, -, @, tab, CR).
 */
export function sanitizeSpreadsheetCell(value: unknown, maxLen: number = 300): string {
  if (value === null || value === undefined) return '';
  const cleaned = String(value)
    .replace(UNSAFE_CONTROL_AND_BIDI_REGEX, '')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, maxLen);
  if (!cleaned) return '';
  if (FORMULA_INJECTION_PREFIX_REGEX.test(cleaned)) {
    return `'${cleaned}`;
  }
  return cleaned;
}

/**
 * Safely quote and neutralize a value for RFC-4180 CSV export.
 */
export function escapeCsvCell(value: unknown, maxLen: number = 300): string {
  const safe = sanitizeSpreadsheetCell(value, maxLen).replace(/"/g, '""');
  return `"${safe}"`;
}
