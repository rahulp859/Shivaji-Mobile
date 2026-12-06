import React, { useState, useEffect } from 'react';
import { ShopProfile, DEFAULT_SHOP_PROFILE } from '../types';
import { Store, X, Save, Phone, MapPin, QrCode, FileText, Tag, Instagram, Link2 } from 'lucide-react';

interface ShopProfileModalProps {
  isOpen: boolean;
  profile: ShopProfile;
  onSave: (nextProfile: ShopProfile) => void;
  onClose: () => void;
}

export const ShopProfileModal: React.FC<ShopProfileModalProps> = ({
  isOpen,
  profile,
  onSave,
  onClose
}) => {
  const [form, setForm] = useState<ShopProfile>(profile);

  useEffect(() => {
    if (isOpen) {
      setForm({ ...DEFAULT_SHOP_PROFILE, ...profile });
    }
  }, [isOpen, profile]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      ...form,
      shopName: form.shopName.trim() || DEFAULT_SHOP_PROFILE.shopName,
      receiptFooter: form.receiptFooter.trim() || DEFAULT_SHOP_PROFILE.receiptFooter
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[85] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-[#171A24] border border-[#202533] rounded-2xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#202533] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-[#5B8DEF]/15 border border-[#5B8DEF]/30 rounded-lg text-[#5B8DEF]">
              <Store size={16} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">Shop Profile &amp; Receipt Branding</h2>
              <p className="text-[11px] text-gray-400">
                Applies automatically to Thermal Bills, A4 Invoices, Job Slips &amp; WhatsApp Receipts
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-gray-400 hover:text-white hover:bg-[#202533] rounded-lg cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-3.5 overflow-y-auto text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="flex items-center gap-1 text-gray-300 font-semibold mb-1">
                <Store size={12} className="text-[#5B8DEF]" />
                <span>Shop Name *</span>
              </label>
              <input
                type="text"
                required
                value={form.shopName}
                onChange={(e) => setForm((p) => ({ ...p, shopName: e.target.value }))}
                placeholder="SHIVAJI MOBILE"
                className="w-full bg-[#0F1117] border border-[#202533] rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#5B8DEF]"
              />
            </div>

            <div>
              <label className="flex items-center gap-1 text-gray-300 font-semibold mb-1">
                <Tag size={12} className="text-[#2DD4BF]" />
                <span>Tagline / Services</span>
              </label>
              <input
                type="text"
                value={form.tagline}
                onChange={(e) => setForm((p) => ({ ...p, tagline: e.target.value }))}
                placeholder="Mobile Sales, Repair & Accessories"
                className="w-full bg-[#0F1117] border border-[#202533] rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#5B8DEF]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="flex items-center gap-1 text-gray-300 font-semibold mb-1">
                <Phone size={12} className="text-emerald-400" />
                <span>Shop Mobile / Helpline</span>
              </label>
              <input
                type="tel"
                value={form.phone}
                onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                placeholder="+91 98XXXXXXXX"
                className="w-full bg-[#0F1117] border border-[#202533] rounded-lg px-3 py-2 text-white font-mono focus:outline-none focus:border-[#5B8DEF]"
              />
            </div>

            <div>
              <label className="flex items-center gap-1 text-gray-300 font-semibold mb-1">
                <QrCode size={12} className="text-amber-400" />
                <span>Shop UPI ID (for Bills &amp; Khata)</span>
              </label>
              <input
                type="text"
                value={form.upiId}
                onChange={(e) => setForm((p) => ({ ...p, upiId: e.target.value }))}
                placeholder="yourshop@upi"
                className="w-full bg-[#0F1117] border border-[#202533] rounded-lg px-3 py-2 text-white font-mono focus:outline-none focus:border-[#5B8DEF]"
              />
            </div>
          </div>

          <div>
            <label className="flex items-center gap-1 text-gray-300 font-semibold mb-1">
              <MapPin size={12} className="text-rose-400" />
              <span>Shop Address (Printed on Receipts)</span>
            </label>
            <input
              type="text"
              value={form.address}
              onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
              placeholder="Shop No. 4, Main Market Road, City"
              className="w-full bg-[#0F1117] border border-[#202533] rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#5B8DEF]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="flex items-center gap-1 text-gray-300 font-semibold mb-1">
                <FileText size={12} className="text-gray-400" />
                <span>GSTIN (Optional — Leave blank if non-GST)</span>
              </label>
              <input
                type="text"
                value={form.gstin}
                onChange={(e) => setForm((p) => ({ ...p, gstin: e.target.value.toUpperCase() }))}
                placeholder="Leave empty if unregistered"
                className="w-full bg-[#0F1117] border border-[#202533] rounded-lg px-3 py-2 text-white font-mono uppercase focus:outline-none focus:border-[#5B8DEF]"
              />
            </div>

            <div>
              <label className="block text-gray-300 font-semibold mb-1">Receipt Footer Line</label>
              <input
                type="text"
                value={form.receiptFooter}
                onChange={(e) => setForm((p) => ({ ...p, receiptFooter: e.target.value }))}
                placeholder="Thank You! Visit Again."
                className="w-full bg-[#0F1117] border border-[#202533] rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#5B8DEF]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="flex items-center gap-1 text-gray-300 font-semibold mb-1">
                <Instagram size={12} className="text-pink-400" />
                <span>Instagram ID (Shown on Bills)</span>
              </label>
              <input
                type="text"
                value={form.instagramHandle || ''}
                onChange={(e) => setForm((p) => ({ ...p, instagramHandle: e.target.value }))}
                placeholder="@shivaji_mobile_"
                className="w-full bg-[#0F1117] border border-[#202533] rounded-lg px-3 py-2 text-white font-mono focus:outline-none focus:border-pink-400"
              />
            </div>

            <div>
              <label className="flex items-center gap-1 text-gray-300 font-semibold mb-1">
                <Link2 size={12} className="text-pink-400" />
                <span>Instagram Profile Link</span>
              </label>
              <input
                type="url"
                value={form.instagramUrl || ''}
                onChange={(e) => setForm((p) => ({ ...p, instagramUrl: e.target.value }))}
                placeholder="https://www.instagram.com/..."
                className="w-full bg-[#0F1117] border border-[#202533] rounded-lg px-3 py-2 text-white text-[11px] font-mono focus:outline-none focus:border-pink-400"
              />
            </div>
          </div>

          {/* Compact Receipt Header Preview */}
          <div className="bg-[#0F1117] border border-[#202533] rounded-xl p-3 text-center space-y-0.5">
            <div className="text-[10px] font-mono uppercase tracking-wider text-gray-500 mb-1">
              Live Receipt Header Preview
            </div>
            <div className="text-sm font-black tracking-wide text-white uppercase">
              {form.shopName.trim() || DEFAULT_SHOP_PROFILE.shopName}
            </div>
            {form.tagline.trim() && <div className="text-[11px] text-gray-400">{form.tagline.trim()}</div>}
            {form.address.trim() && <div className="text-[10px] text-gray-400">{form.address.trim()}</div>}
            <div className="text-[10px] font-mono text-gray-400 flex items-center justify-center gap-3 flex-wrap">
              {form.phone.trim() && <span>Ph: {form.phone.trim()}</span>}
              {form.gstin.trim() && <span>GSTIN: {form.gstin.trim()}</span>}
              {form.upiId.trim() && <span>UPI: {form.upiId.trim()}</span>}
              {form.instagramHandle?.trim() && <span className="text-pink-400">IG: {form.instagramHandle.trim()}</span>}
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-[#202533]">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 bg-[#0F1117] hover:bg-[#202533] border border-[#202533] rounded-lg text-gray-300 font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex items-center gap-1.5 px-4 py-2 bg-[#2DD4BF] hover:bg-[#22c3ae] text-[#0F1117] font-bold rounded-lg cursor-pointer"
            >
              <Save size={14} />
              <span>Save Shop Profile</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
