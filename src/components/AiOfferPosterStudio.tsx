import React, { useState } from 'react';
import {
  DEFAULT_SHOP_PROFILE,
  ShopBrandingSettings,
  ShopProfile
} from '../types';
import {
  buildWhatsAppTextUrl,
  shareElementAsWhatsAppImage
} from '../utils/shareReceiptImage';
import { openSafeUrl } from './AppDialogProvider';
import {
  Sparkles,
  MessageCircle,
  Image as ImageIcon,
  Copy,
  Check,
  MapPin,
  Phone,
  CheckCircle2,
  Send
} from 'lucide-react';

interface AiOfferPosterStudioProps {
  shopProfile?: ShopProfile;
  brandingSettings?: ShopBrandingSettings;
  onUseInCampaign?: (title: string, message: string) => void;
}

interface GeneratedOfferState {
  badgeText: string;
  headline: string;
  subheadline: string;
  highlights: string[];
  whatsappMessage: string;
}

const QUICK_OFFER_IDEAS = [
  'Tempered Glass & Display Folder Combo Offer',
  'Original Mobile Battery + Free Fitting Offer',
  'Fast Charger & Neckband Weekend Mega Discount',
  'Old Phone Exchange + New Cover & Glass Free'
];

function buildFallbackOffer(offerIdea: string, shop: ShopProfile): GeneratedOfferState {
  const cleanIdea = offerIdea.trim() || 'Special Mobile Accessories & Repair Offer';
  const address = shop.address || 'Chhatarpur Chowk, Main Road, Bagdona';
  const phone = shop.phone || '9926557638, 8602574148';
  const shopName = (shop.shopName || 'SHIVAJI MOBILE').toUpperCase();

  return {
    badgeText: 'LIMITED TIME OFFER',
    headline: cleanIdea,
    subheadline: 'Best quality parts & accessories ab dhamakedar local offer price mein!',
    highlights: [
      '100% Genuine Quality & Checking Warranty',
      'Fast Same-Day Fitting & Service',
      'Limited Stock — Aaj Hi Store Visit Karein'
    ],
    whatsappMessage: `🎉 *${shopName} — SPECIAL OFFER!* 🎉\n\n🔥 *${cleanIdea}*\n\nNamaste! Aapke phone ke liye best quality parts, accessories aur repair service ab special offer price mein available hai.\n\n✅ Genuine Quality & Warranty\n✅ Fast Fitting & Trusted Service\n✅ Best Local Price Guarantee\n\n📍 *Address:* ${address}\n📞 *Call / WhatsApp:* ${phone}\n\nAaj hi ${shop.shopName || 'Shivaji Mobile'} visit karein! 🙏`
  };
}

export const AiOfferPosterStudio: React.FC<AiOfferPosterStudioProps> = ({
  shopProfile,
  brandingSettings,
  onUseInCampaign
}) => {
  const shop = { ...DEFAULT_SHOP_PROFILE, ...(shopProfile || {}) };
  const logoSrc = brandingSettings?.customLogoDataUrl || './logo.png';

  const [offerIdea, setOfferIdea] = useState('Tempered Glass & Display Folder Combo Offer');
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [copied, setCopied] = useState(false);
  const [isSharingPoster, setIsSharingPoster] = useState(false);
  const [shareNote, setShareNote] = useState('');

  const [offer, setOffer] = useState<GeneratedOfferState>(() =>
    buildFallbackOffer('Tempered Glass & Display Folder Combo Offer', shop)
  );

  const handleGenerateOffer = async (customIdea?: string) => {
    const ideaToUse = (customIdea ?? offerIdea).trim();
    if (!ideaToUse) {
      setErrorMsg('Please enter a short offer idea first.');
      return;
    }

    setErrorMsg('');
    setShareNote('');
    setIsGenerating(true);

    try {
      const response = await fetch('/api/marketing-offer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          offerIdea: ideaToUse,
          shopName: shop.shopName,
          address: shop.address,
          phone: shop.phone,
          instagramHandle: shop.instagramHandle
        })
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.error || 'Could not reach AI offer generator.');
      }

      setOffer({
        badgeText: data.badgeText || 'LIMITED TIME OFFER',
        headline: data.headline || ideaToUse,
        subheadline: data.subheadline || 'Special shop offer at genuine prices!',
        highlights:
          Array.isArray(data.highlights) && data.highlights.length > 0
            ? data.highlights
            : ['Genuine Quality Parts', 'Fast Fitting Service', 'Visit Store Today'],
        whatsappMessage: data.whatsappMessage || buildFallbackOffer(ideaToUse, shop).whatsappMessage
      });
    } catch (err: any) {
      // Graceful offline/network fallback so owner can still customize & share poster immediately
      setOffer(buildFallbackOffer(ideaToUse, shop));
      setErrorMsg(
        err?.message
          ? `${err.message} — Ready-to-edit Hinglish offer template loaded instead.`
          : 'Offline mode — Ready-to-edit Hinglish offer template loaded.'
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopyText = () => {
    navigator.clipboard.writeText(offer.whatsappMessage).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleSendTextOnWhatsApp = () => {
    const url = buildWhatsAppTextUrl('', offer.whatsappMessage);
    openSafeUrl(url);
  };

  const handleSharePosterImage = async () => {
    setIsSharingPoster(true);
    setShareNote('');
    try {
      const res = await shareElementAsWhatsAppImage({
        elementId: 'shivaji-promo-poster',
        fileName: `Shivaji_Mobile_Offer_${Date.now()}.png`,
        text: offer.whatsappMessage,
        title: `${shop.shopName} — ${offer.headline}`,
        pixelRatio: 3,
        preferSystemShare: true
      });
      if (res.method === 'native-share') {
        setShareNote('Promotional poster shared successfully!');
      } else if (res.method === 'download-fallback') {
        setShareNote(res.message);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not render poster PNG image.');
    } finally {
      setIsSharingPoster(false);
    }
  };

  return (
    <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h3 className="text-sm sm:text-base font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Sparkles size={16} className="text-teal-600 dark:text-teal-400" />
            <span>Marketing &amp; Offer Poster Studio (Free AI)</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Enter a short shop offer to generate a Hinglish WhatsApp promo message &amp; shareable PNG poster card.
          </p>
        </div>
      </div>

      {/* Offer Prompt Input + Quick Presets */}
      <div className="space-y-2.5">
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={offerIdea}
            onChange={(e) => setOfferIdea(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleGenerateOffer();
              }
            }}
            placeholder="e.g., Tempered Glass & Display Folder Combo Offer"
            className="flex-1 bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-teal-500"
          />
          <button
            type="button"
            disabled={isGenerating}
            onClick={() => handleGenerateOffer()}
            className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 active:scale-95 transition-all cursor-pointer disabled:opacity-50 shrink-0"
          >
            {isGenerating ? (
              <>
                <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                <span>Generating...</span>
              </>
            ) : (
              <>
                <Sparkles size={14} />
                <span>Generate Offer with AI</span>
              </>
            )}
          </button>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {QUICK_OFFER_IDEAS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => {
                setOfferIdea(preset);
                handleGenerateOffer(preset);
              }}
              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#090D16] dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
            >
              {preset}
            </button>
          ))}
        </div>

        {errorMsg && (
          <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/35 text-amber-800 dark:text-amber-300 text-[11px]">
            {errorMsg}
          </div>
        )}
      </div>

      {/* Main Split Workspace: Left = Editable Hinglish Copy & Share Controls | Right = Branded Promotional Poster Card */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        {/* LEFT: Editable WhatsApp Promo Message + Poster Headline Tweaks */}
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                Poster Headline
              </label>
              <input
                type="text"
                value={offer.headline}
                onChange={(e) => setOffer((prev) => ({ ...prev, headline: e.target.value }))}
                className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-teal-500"
              />
            </div>
            <div>
              <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                Top Tagline Badge
              </label>
              <input
                type="text"
                value={offer.badgeText}
                onChange={(e) => setOffer((prev) => ({ ...prev, badgeText: e.target.value }))}
                className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-teal-500"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
                WhatsApp Promo Message (Hinglish)
              </label>
              <button
                type="button"
                onClick={handleCopyText}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
              >
                {copied ? <Check size={12} /> : <Copy size={12} />}
                <span>{copied ? 'Copied' : 'Copy Text'}</span>
              </button>
            </div>
            <textarea
              rows={8}
              value={offer.whatsappMessage}
              onChange={(e) => setOffer((prev) => ({ ...prev, whatsappMessage: e.target.value }))}
              className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl p-3 text-xs text-slate-900 dark:text-slate-100 leading-relaxed focus:outline-none focus:border-[#25D366]"
            />
          </div>

          {/* Dual Share Controls: Share as WhatsApp Text | Share Poster PNG Image */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleSendTextOnWhatsApp}
              className="py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <MessageCircle size={14} className="text-[#25D366] shrink-0" />
              <span>Share Offer Text</span>
            </button>

            <button
              type="button"
              disabled={isSharingPoster}
              onClick={handleSharePosterImage}
              className="py-2.5 px-3 rounded-xl bg-[#25D366] hover:bg-[#20ba5a] text-[#0F1117] font-extrabold text-xs flex items-center justify-center gap-1.5 active:scale-95 transition-all cursor-pointer disabled:opacity-50"
            >
              {isSharingPoster ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-[#0F1117] border-t-transparent rounded-full animate-spin shrink-0" />
                  <span>Rendering PNG...</span>
                </>
              ) : (
                <>
                  <ImageIcon size={14} className="shrink-0" />
                  <span>Share Poster Image</span>
                </>
              )}
            </button>
          </div>

          {onUseInCampaign && (
            <button
              type="button"
              onClick={() => onUseInCampaign(offer.headline, offer.whatsappMessage)}
              className="w-full py-2 px-3 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-500/15 dark:hover:bg-blue-500/25 border border-blue-200 dark:border-blue-500/35 text-blue-700 dark:text-blue-300 font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Send size={13} />
              <span>Load into Customer Broadcast Composer Below</span>
            </button>
          )}

          {shareNote && (
            <div className="px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/35 text-emerald-800 dark:text-emerald-300 text-[11px]">
              {shareNote}
            </div>
          )}
        </div>

        {/* RIGHT: Live Branded Shivaji Mobile Promotional Poster Card (#shivaji-promo-poster) */}
        <div className="flex flex-col items-center">
          <div className="w-full overflow-x-auto flex justify-center py-1">
            <div
              id="shivaji-promo-poster"
              style={{
                width: '400px',
                backgroundColor: '#0F172A',
                color: '#FFFFFF',
                borderRadius: '16px',
                overflow: 'hidden',
                fontFamily:
                  '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
                border: '2px solid #0F766E',
                boxSizing: 'border-box',
                flexShrink: 0
              }}
            >
              {/* TOP BRAND BAR */}
              <div
                style={{
                  backgroundColor: '#FFFFFF',
                  color: '#0F172A',
                  padding: '16px 20px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  borderBottom: '4px solid #0F766E'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '11px', minWidth: 0 }}>
                  <div
                    style={{
                      width: '48px',
                      height: '48px',
                      borderRadius: '10px',
                      border: '1px solid #CBD5E1',
                      backgroundColor: '#FFFFFF',
                      padding: '4px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0
                    }}
                  >
                    <img
                      src={logoSrc}
                      alt={shop.shopName}
                      style={{
                        width: '100%',
                        height: '100%',
                        objectFit: 'contain',
                        display: 'block'
                      }}
                    />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: '17px',
                        fontWeight: 900,
                        letterSpacing: '0.02em',
                        color: '#0F172A',
                        textTransform: 'uppercase',
                        lineHeight: 1.1
                      }}
                    >
                      {shop.shopName}
                    </div>
                    <div
                      style={{
                        fontSize: '10px',
                        fontWeight: 600,
                        color: '#475569',
                        marginTop: '3px'
                      }}
                    >
                      {shop.tagline || 'Mobile Sales, Repair & Accessories'}
                    </div>
                  </div>
                </div>
              </div>

              {/* HERO OFFER PANEL */}
              <div
                style={{
                  padding: '22px 22px 18px 22px',
                  backgroundColor: '#0F172A'
                }}
              >
                <div
                  style={{
                    display: 'inline-block',
                    backgroundColor: '#F59E0B',
                    color: '#0F172A',
                    fontSize: '10px',
                    fontWeight: 900,
                    letterSpacing: '0.09em',
                    padding: '4px 10px',
                    borderRadius: '5px',
                    textTransform: 'uppercase',
                    marginBottom: '12px'
                  }}
                >
                  {offer.badgeText || 'SPECIAL OFFER'}
                </div>

                <div
                  style={{
                    fontSize: '23px',
                    fontWeight: 900,
                    lineHeight: 1.18,
                    color: '#FFFFFF',
                    letterSpacing: '-0.01em',
                    marginBottom: '8px'
                  }}
                >
                  {offer.headline}
                </div>

                <div
                  style={{
                    fontSize: '12.5px',
                    lineHeight: 1.45,
                    color: '#CBD5E1',
                    marginBottom: '16px'
                  }}
                >
                  {offer.subheadline}
                </div>

                {/* HIGHLIGHTS BOX */}
                <div
                  style={{
                    backgroundColor: '#1E293B',
                    border: '1px solid #334155',
                    borderRadius: '10px',
                    padding: '12px 14px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '7px'
                  }}
                >
                  {offer.highlights.map((hl, idx) => (
                    <div
                      key={`${idx}_${hl}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        fontSize: '11.5px',
                        fontWeight: 600,
                        color: '#F8FAFC'
                      }}
                    >
                      <CheckCircle2
                        size={14}
                        style={{ color: '#2DD4BF', flexShrink: 0 }}
                      />
                      <span>{hl}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* SHOP ADDRESS & CONTACT FOOTER */}
              <div
                style={{
                  backgroundColor: '#0F766E',
                  color: '#FFFFFF',
                  padding: '13px 20px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '5px'
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '7px',
                    fontSize: '11px',
                    fontWeight: 600,
                    lineHeight: 1.35
                  }}
                >
                  <MapPin size={13} style={{ flexShrink: 0, marginTop: '2px', color: '#CCFBF1' }} />
                  <span>{shop.address || 'Chhatarpur Chowk, Main Road, Bagdona'}</span>
                </div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    flexWrap: 'wrap',
                    paddingTop: '4px',
                    borderTop: '1px solid rgba(255,255,255,0.22)'
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      fontSize: '12px',
                      fontWeight: 800,
                      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace'
                    }}
                  >
                    <Phone size={12} style={{ color: '#FDE68A' }} />
                    <span>{shop.phone || '9926557638, 8602574148'}</span>
                  </div>
                  {shop.instagramHandle && (
                    <span
                      style={{
                        fontSize: '10px',
                        fontWeight: 700,
                        color: '#CCFBF1'
                      }}
                    >
                      IG: {shop.instagramHandle}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
          <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-2 text-center">
            Live poster preview — tap &ldquo;Share Poster Image&rdquo; to export &amp; send as a sharp PNG on WhatsApp.
          </p>
        </div>
      </div>
    </section>
  );
};
