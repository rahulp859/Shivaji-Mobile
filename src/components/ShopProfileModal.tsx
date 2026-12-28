import React, { useState, useEffect, useRef } from 'react';
import {
  ShopProfile,
  DEFAULT_SHOP_PROFILE,
  ShopBrandingSettings,
  DEFAULT_SHOP_BRANDING,
  FrpRecord
} from '../types';
import {
  Store,
  X,
  Save,
  Phone,
  MapPin,
  QrCode,
  FileText,
  Tag,
  Instagram,
  Link2,
  Upload,
  Trash2,
  RotateCcw,
  PenLine,
  Image as ImageIcon,
  FileSpreadsheet,
  ExternalLink,
  Download,
  ShieldCheck,
  Clock,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { compressBrandingImage } from '../utils/imageCompress';
import { DEFAULT_MASTER_LOGO_SRC } from './BrandedReceiptCard';
import { openSafeUrl } from './AppDialogProvider';
import { getOpenableFrpSheetUrl } from '../services/frpDriveSync';
import { useModalBackHandler } from '../hooks/useModalBackHandler';
import type { LocalSnapshot, RecycleBinItem } from '../lib/localDb';

interface ShopProfileModalProps {
  isOpen: boolean;
  profile: ShopProfile;
  brandingSettings?: ShopBrandingSettings;
  frpRecords?: FrpRecord[];
  backupSummary?: {
    products: number;
    transactions: number;
    frp: number;
    khataParties: number;
    khataEntries: number;
    repairJobs: number;
    projectId?: string;
  };
  onExportBackup?: () => void;
  onImportBackup?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  recycleBin?: RecycleBinItem[];
  snapshots?: LocalSnapshot[];
  onRestoreFromRecycleBin?: (binId: string) => void;
  onRemoveFromRecycleBin?: (binId: string) => void;
  onRestoreFromSnapshot?: (snapshotId: string) => void;
  onSave: (nextProfile: ShopProfile, nextBranding?: ShopBrandingSettings) => void;
  onClose: () => void;
}

export const ShopProfileModal: React.FC<ShopProfileModalProps> = ({
  isOpen,
  profile,
  brandingSettings,
  frpRecords = [],
  backupSummary,
  onExportBackup,
  onImportBackup,
  recycleBin = [],
  snapshots = [],
  onRestoreFromRecycleBin,
  onRemoveFromRecycleBin,
  onRestoreFromSnapshot,
  onSave,
  onClose
}) => {
  const [form, setForm] = useState<ShopProfile>(profile);
  const [branding, setBranding] = useState<ShopBrandingSettings>(
    brandingSettings || DEFAULT_SHOP_BRANDING
  );
  const [uploadError, setUploadError] = useState<string>('');
  const [uploadingField, setUploadingField] = useState<'logo' | 'qr' | null>(null);
  const [showSafetyVault, setShowSafetyVault] = useState<boolean>(false);

  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const qrInputRef = useRef<HTMLInputElement | null>(null);
  const backupImportInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setForm({ ...DEFAULT_SHOP_PROFILE, ...profile });
      setBranding({ ...DEFAULT_SHOP_BRANDING, ...(brandingSettings || {}) });
      setUploadError('');
      setUploadingField(null);
    }
  }, [isOpen, profile, brandingSettings]);

  useModalBackHandler(isOpen, onClose, 'shop-profile');

  if (!isOpen) return null;

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError('');
    setUploadingField('logo');
    try {
      const dataUrl = await compressBrandingImage(file, {
        maxDimension: 360,
        maxChars: 140000,
        preserveTransparency: true,
        initialQuality: 0.88
      });
      setBranding((prev) => ({ ...prev, customLogoDataUrl: dataUrl }));
    } catch (err: any) {
      setUploadError(err?.message || 'Could not process shop logo image.');
    } finally {
      setUploadingField(null);
    }
  };

  const handleQrFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError('');
    setUploadingField('qr');
    try {
      const dataUrl = await compressBrandingImage(file, {
        maxDimension: 560,
        maxChars: 220000,
        preserveTransparency: false,
        initialQuality: 0.9
      });
      setBranding((prev) => ({ ...prev, upiQrImageDataUrl: dataUrl }));
    } catch (err: any) {
      setUploadError(err?.message || 'Could not process UPI QR code image.');
    } finally {
      setUploadingField(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nextProfile: ShopProfile = {
      ...form,
      shopName: form.shopName.trim() || DEFAULT_SHOP_PROFILE.shopName,
      receiptFooter: form.receiptFooter.trim() || DEFAULT_SHOP_PROFILE.receiptFooter
    };
    const nextBranding: ShopBrandingSettings = {
      ...branding,
      customLogoDataUrl: (branding.customLogoDataUrl || '').trim(),
      upiQrImageDataUrl: (branding.upiQrImageDataUrl || '').trim(),
      authorizedSignatureName:
        (branding.authorizedSignatureName || '').trim() ||
        nextProfile.shopName ||
        DEFAULT_SHOP_BRANDING.authorizedSignatureName
    };
    onSave(nextProfile, nextBranding);
    onClose();
  };

  const hasCustomLogo = Boolean((branding.customLogoDataUrl || '').trim());
  const activeLogoSrc = hasCustomLogo ? branding.customLogoDataUrl : DEFAULT_MASTER_LOGO_SRC;
  const activeSignature =
    branding.authorizedSignatureName.trim() ||
    form.shopName.trim() ||
    DEFAULT_SHOP_BRANDING.authorizedSignatureName;

  return (
    <div
      className="fixed inset-0 z-[85] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/40 rounded-lg text-blue-600 dark:text-blue-400">
              <Store size={16} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Bill &amp; Branding Settings (Owner Only)
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Synced to Cloud &amp; applied across Branded Receipt PNGs, Thermal Slips, Repair Jobs &amp; Khata
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto text-xs">
          {/* SECTION 1: SHOP IDENTITY */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="flex items-center gap-1 text-slate-700 dark:text-slate-300 font-semibold mb-1">
                <Store size={12} className="text-blue-600 dark:text-blue-400" />
                <span>Shop Name *</span>
              </label>
              <input
                type="text"
                required
                value={form.shopName}
                onChange={(e) => setForm((p) => ({ ...p, shopName: e.target.value }))}
                placeholder="SHIVAJI MOBILE"
                className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
              />
            </div>

            <div>
              <label className="flex items-center gap-1 text-slate-700 dark:text-slate-300 font-semibold mb-1">
                <Tag size={12} className="text-teal-700 dark:text-teal-300" />
                <span>Tagline / Services</span>
              </label>
              <input
                type="text"
                value={form.tagline}
                onChange={(e) => setForm((p) => ({ ...p, tagline: e.target.value }))}
                placeholder="Mobile Sales, Repair & Accessories"
                className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="flex items-center gap-1 text-slate-700 dark:text-slate-300 font-semibold mb-1">
                <Phone size={12} className="text-emerald-700 dark:text-emerald-400" />
                <span>Shop Mobile / Helpline</span>
              </label>
              <input
                type="tel"
                value={form.phone}
                onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                placeholder="+91 98XXXXXXXX"
                className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
              />
            </div>

            <div>
              <label className="flex items-center gap-1 text-slate-700 dark:text-slate-300 font-semibold mb-1">
                <QrCode size={12} className="text-amber-700 dark:text-amber-400" />
                <span>Shop UPI ID (for Bills &amp; Khata)</span>
              </label>
              <input
                type="text"
                value={form.upiId}
                onChange={(e) => setForm((p) => ({ ...p, upiId: e.target.value }))}
                placeholder="yourshop@upi"
                className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
              />
            </div>
          </div>

          <div>
            <label className="flex items-center gap-1 text-slate-700 dark:text-slate-300 font-semibold mb-1">
              <MapPin size={12} className="text-rose-700 dark:text-rose-400" />
              <span>Shop Address (Printed on Receipts)</span>
            </label>
            <input
              type="text"
              value={form.address}
              onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
              placeholder="Chhatarpur Chowk, Main Road, Bagdona"
              className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
            />
          </div>

          {/* SECTION 2: BILL & BRANDING ASSETS (LOGO, CUSTOM UPI QR, AUTHORIZED SIGNATURE) */}
          <div className="bg-slate-50 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-3.5">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
              <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <ImageIcon size={14} className="text-teal-600 dark:text-teal-400" />
                <span>Receipt Logo, UPI QR &amp; Authorized Signature</span>
              </div>
              <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                Cloud Synced
              </span>
            </div>

            {uploadError && (
              <div className="px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300 text-[11px]">
                {uploadError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Shop Logo Upload */}
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800 dark:text-slate-200 text-[11px]">
                    Shop Logo (Receipt Header)
                  </span>
                  {branding.customLogoDataUrl && (
                    <button
                      type="button"
                      onClick={() => setBranding((p) => ({ ...p, customLogoDataUrl: '' }))}
                      className="inline-flex items-center gap-1 text-[10px] text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 cursor-pointer"
                      title="Revert to built-in Shivaji Mobile logo"
                    >
                      <RotateCcw size={11} />
                      <span>Default</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <div
                    className={`w-14 h-14 bg-white border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0 overflow-hidden ${
                      hasCustomLogo ? 'rounded-xl p-1.5' : 'rounded-full'
                    }`}
                  >
                    <img
                      src={activeLogoSrc}
                      alt="Shop Logo Preview"
                      className={
                        hasCustomLogo
                          ? 'w-full h-full object-contain'
                          : 'w-full h-full object-cover scale-105'
                      }
                    />
                  </div>
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleLogoFileChange}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingField === 'logo'}
                      onClick={() => logoInputRef.current?.click()}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                    >
                      <Upload size={12} />
                      <span>
                        {uploadingField === 'logo'
                          ? 'Compressing...'
                          : branding.customLogoDataUrl
                            ? 'Replace Logo'
                            : 'Upload Custom Logo'}
                      </span>
                    </button>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                      {branding.customLogoDataUrl
                        ? 'Custom logo active on bills.'
                        : 'Using default Shivaji Mobile logo.'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Custom UPI QR Upload */}
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800 dark:text-slate-200 text-[11px]">
                    UPI QR Code (PhonePe / GPay)
                  </span>
                  {branding.upiQrImageDataUrl && (
                    <button
                      type="button"
                      onClick={() => setBranding((p) => ({ ...p, upiQrImageDataUrl: '' }))}
                      className="inline-flex items-center gap-1 text-[10px] text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                      title="Remove uploaded QR image"
                    >
                      <Trash2 size={11} />
                      <span>Remove</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <div className="w-14 h-14 rounded-xl bg-white border border-slate-200 dark:border-slate-700 p-1 flex items-center justify-center shrink-0 overflow-hidden">
                    {branding.upiQrImageDataUrl ? (
                      <img
                        src={branding.upiQrImageDataUrl}
                        alt="Shop UPI QR Preview"
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <QrCode size={24} className="text-slate-300 dark:text-slate-600" />
                    )}
                  </div>
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <input
                      ref={qrInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleQrFileChange}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingField === 'qr'}
                      onClick={() => qrInputRef.current?.click()}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 dark:bg-teal-500/15 dark:hover:bg-teal-500/25 border border-teal-200 dark:border-teal-500/35 text-teal-800 dark:text-teal-300 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                    >
                      <Upload size={12} />
                      <span>
                        {uploadingField === 'qr'
                          ? 'Compressing...'
                          : branding.upiQrImageDataUrl
                            ? 'Replace UPI QR'
                            : 'Upload UPI QR Image'}
                      </span>
                    </button>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                      {branding.upiQrImageDataUrl
                        ? 'Shown as SCAN TO PAY on receipts.'
                        : 'Hidden on receipts until uploaded.'}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Authorized Signature Name */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div>
                <label className="flex items-center gap-1 text-slate-700 dark:text-slate-300 font-semibold mb-1">
                  <PenLine size={12} className="text-blue-600 dark:text-blue-400" />
                  <span>Authorized Signature Name</span>
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={branding.authorizedSignatureName}
                  onChange={(e) =>
                    setBranding((p) => ({ ...p, authorizedSignatureName: e.target.value }))
                  }
                  placeholder="Shivaji Mobile"
                  className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-semibold focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                />
              </div>

              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-center">
                <div className="text-xs font-extrabold text-slate-900 dark:text-white tracking-tight">
                  {activeSignature}
                </div>
                <div className="mt-1 border-t border-slate-400 dark:border-slate-600 pt-0.5 text-[9px] uppercase tracking-wider text-slate-600 dark:text-slate-400">
                  {(form.shopName.trim() || 'SHIVAJI MOBILE').toUpperCase()} - AUTHORIZED
                </div>
              </div>
            </div>
          </div>

          {/* SECTION 3: OPTIONAL GST, FOOTER & INSTAGRAM */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="flex items-center gap-1 text-slate-700 dark:text-slate-300 font-semibold mb-1">
                <FileText size={12} className="text-slate-500 dark:text-slate-400" />
                <span>GSTIN (Optional)</span>
              </label>
              <input
                type="text"
                value={form.gstin}
                onChange={(e) => setForm((p) => ({ ...p, gstin: e.target.value.toUpperCase() }))}
                placeholder="Leave empty if unregistered"
                className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono uppercase focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
              />
            </div>

            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-semibold mb-1">
                Receipt Footer / Warranty Note
              </label>
              <input
                type="text"
                value={form.receiptFooter}
                onChange={(e) => setForm((p) => ({ ...p, receiptFooter: e.target.value }))}
                placeholder="Thank you for visiting SHIVAJI MOBILE!"
                className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="flex items-center gap-1 text-slate-700 dark:text-slate-300 font-semibold mb-1">
                <Instagram size={12} className="text-pink-500" />
                <span>Instagram ID (Shown on Bills &amp; Posters)</span>
              </label>
              <input
                type="text"
                value={form.instagramHandle || ''}
                onChange={(e) => setForm((p) => ({ ...p, instagramHandle: e.target.value }))}
                placeholder="@shivaji_mobile_"
                className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-pink-400"
              />
            </div>

            <div>
              <label className="flex items-center gap-1 text-slate-700 dark:text-slate-300 font-semibold mb-1">
                <Link2 size={12} className="text-pink-500" />
                <span>Instagram Profile Link</span>
              </label>
              <input
                type="url"
                value={form.instagramUrl || ''}
                onChange={(e) => setForm((p) => ({ ...p, instagramUrl: e.target.value }))}
                placeholder="https://www.instagram.com/..."
                className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-slate-900 dark:text-white text-[11px] font-mono focus:outline-none focus:border-pink-400"
              />
            </div>
          </div>

          {/* SECTION 4: FRP GOOGLE SHEET & DRIVE ARCHIVE */}
          {(() => {
            const sheetInfo = getOpenableFrpSheetUrl(frpRecords);
            return (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-500/35 bg-emerald-50/70 dark:bg-emerald-500/10 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300 font-bold text-xs">
                    <FileSpreadsheet size={15} />
                    <span>FRP Google Sheet Register (Shivaji_Mobile_FRP_Register)</span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-snug">
                    {sheetInfo.isDirectSheet
                      ? 'Every FRP entry & Google Drive ID photo syncs automatically. Open anytime to view, share, or export Excel/PDF.'
                      : 'ID proof JPEGs upload to Google Drive & rows auto-sync to your Google Sheet. Open Drive register anytime.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openSafeUrl(sheetInfo.url)}
                  className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm transition-colors cursor-pointer"
                >
                  <FileSpreadsheet size={14} />
                  <span>Open FRP Google Sheet</span>
                  <ExternalLink size={12} />
                </button>
              </div>
            );
          })()}

          {/* SECTION 5: SAFE JSON BACKUP & RESTORE */}
          {(onExportBackup || onImportBackup) && (
            <div className="rounded-xl border border-blue-200 dark:border-blue-500/35 bg-blue-50/70 dark:bg-blue-500/10 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-blue-900 dark:text-blue-200 font-bold text-xs">
                  <ShieldCheck size={15} />
                  <span>Full Shop Backup &amp; Restore (JSON)</span>
                </div>
                {backupSummary?.projectId && (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-white/80 dark:bg-[#090D16] border border-blue-200 dark:border-blue-500/30 text-blue-700 dark:text-blue-300">
                    DB: {backupSummary.projectId}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                {backupSummary
                  ? `Includes ${backupSummary.products} Stock items, ${backupSummary.transactions} Bills, ${backupSummary.frp} FRP entries, ${backupSummary.khataParties} Khata parties (${backupSummary.khataEntries} entries) & ${backupSummary.repairJobs} Repair jobs.`
                  : 'Download a safe copy of all FRP, Software, Stock, Khata, Quick Bill, and Repair records to your phone or PC anytime.'}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {onExportBackup && (
                  <button
                    type="button"
                    onClick={onExportBackup}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-sm transition-colors cursor-pointer"
                  >
                    <Download size={14} />
                    <span>Export Backup (JSON)</span>
                  </button>
                )}
                {onImportBackup && (
                  <>
                    <input
                      ref={backupImportInputRef}
                      type="file"
                      accept=".json,application/json,text/plain"
                      onChange={onImportBackup}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => backupImportInputRef.current?.click()}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-white dark:bg-[#090D16] hover:bg-slate-100 dark:hover:bg-slate-800 border border-blue-300 dark:border-blue-500/40 text-blue-800 dark:text-blue-200 font-bold text-xs transition-colors cursor-pointer"
                    >
                      <Upload size={14} />
                      <span>Import Backup (JSON)</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          {/* SECTION 6: RECYCLE BIN & DAILY AUTO-SNAPSHOTS */}
          {(onRestoreFromRecycleBin || onRestoreFromSnapshot) && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-500/35 bg-amber-50/70 dark:bg-amber-500/10 p-3.5 space-y-2.5">
              <button
                type="button"
                onClick={() => setShowSafetyVault((v) => !v)}
                className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
              >
                <div className="flex items-center gap-1.5 text-amber-900 dark:text-amber-200 font-bold text-xs">
                  <Clock size={15} />
                  <span>
                    Recycle Bin ({recycleBin.length}) &amp; Daily Backups ({snapshots.length})
                  </span>
                </div>
                <span className="text-amber-700 dark:text-amber-300">
                  {showSafetyVault ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                </span>
              </button>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                Manually deleted Stock, Quick Bill, FRP, and Khata items are archived locally so you can restore them anytime. An automatic full local backup saves once every day.
              </p>

              {showSafetyVault && (
                <div className="space-y-3 pt-1">
                  {/* Deleted Items (Recycle Bin) */}
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                      Deleted Items (Restore Anytime)
                    </div>
                    {recycleBin.length === 0 ? (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 bg-white/70 dark:bg-[#090D16] border border-amber-200/70 dark:border-slate-800 rounded-lg px-3 py-2">
                        Recycle Bin is empty.
                      </div>
                    ) : (
                      <div className="max-h-44 overflow-y-auto space-y-1.5 pr-0.5">
                        {recycleBin.slice(0, 40).map((item) => {
                          const colBadge =
                            item.collection === 'frp_records'
                              ? 'FRP'
                              : item.collection === 'products'
                                ? 'Stock'
                                : item.collection === 'transactions'
                                  ? 'Bill'
                                  : item.collection === 'khata_parties'
                                    ? 'Party'
                                    : 'Khata';
                          return (
                            <div
                              key={item.binId}
                              className="flex items-center justify-between gap-2 bg-white dark:bg-[#090D16] border border-amber-200/80 dark:border-slate-800 rounded-lg px-2.5 py-2"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span className="shrink-0 text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-200">
                                    {colBadge}
                                  </span>
                                  <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100 truncate">
                                    {item.label}
                                  </span>
                                </div>
                                <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                  {item.subLabel ? `${item.subLabel} • ` : ''}
                                  {new Date(item.deletedAt).toLocaleString('en-IN', {
                                    day: '2-digit',
                                    month: 'short',
                                    hour: '2-digit',
                                    minute: '2-digit'
                                  })}
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                {onRestoreFromRecycleBin && (
                                  <button
                                    type="button"
                                    onClick={() => onRestoreFromRecycleBin(item.binId)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold cursor-pointer"
                                  >
                                    <RotateCcw size={11} />
                                    Restore
                                  </button>
                                )}
                                {onRemoveFromRecycleBin && (
                                  <button
                                    type="button"
                                    onClick={() => onRemoveFromRecycleBin(item.binId)}
                                    title="Remove from Recycle Bin"
                                    className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 cursor-pointer"
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Daily Auto-Snapshots */}
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                      Daily Local Snapshots (Last 14)
                    </div>
                    {snapshots.length === 0 ? (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 bg-white/70 dark:bg-[#090D16] border border-amber-200/70 dark:border-slate-800 rounded-lg px-3 py-2">
                        First daily backup will be saved automatically in a few seconds.
                      </div>
                    ) : (
                      <div className="max-h-36 overflow-y-auto space-y-1.5 pr-0.5">
                        {snapshots.slice(0, 14).map((snap) => (
                          <div
                            key={snap.id}
                            className="flex items-center justify-between gap-2 bg-white dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5"
                          >
                            <div className="min-w-0">
                              <div className="text-[11px] font-bold text-slate-800 dark:text-slate-100 truncate">
                                {snap.label}
                              </div>
                              <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                {snap.productsCount} Stock • {snap.transactionsCount} Bills
                                {typeof snap.frpCount === 'number' ? ` • ${snap.frpCount} FRP` : ''}
                                {typeof snap.khataPartiesCount === 'number' ? ` • ${snap.khataPartiesCount} Khata` : ''}
                              </div>
                            </div>
                            {onRestoreFromSnapshot && (
                              <button
                                type="button"
                                onClick={() => onRestoreFromSnapshot(snap.id)}
                                className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md border border-blue-300 dark:border-blue-500/40 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-500/10 text-[10px] font-bold cursor-pointer"
                              >
                                <RotateCcw size={10} />
                                Restore
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 bg-slate-100/80 dark:bg-[#090D16] hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-700 dark:text-slate-300 font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={uploadingField !== null}
              className="flex items-center gap-1.5 px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-lg cursor-pointer disabled:opacity-50"
            >
              <Save size={14} />
              <span>Save Branding &amp; Profile</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
