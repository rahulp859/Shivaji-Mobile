import React, { useState, useMemo, useEffect } from 'react';
import { Transaction, ShopProfile, ShopBrandingSettings } from '../types';
import { AiOfferPosterStudio } from './AiOfferPosterStudio';
import { 
  Megaphone, 
  Users, 
  Sparkles, 
  Share2, 
  CheckCircle, 
  Copy, 
  Link2, 
  Plus, 
  Trash2, 
  Search, 
  HelpCircle, 
  TrendingUp, 
  AlertCircle,
  ExternalLink,
  ChevronRight,
  UserCheck,
  X,
  FileText,
  Image,
  UploadCloud,
  Download,
  Paperclip
} from 'lucide-react';
import { useAppDialog, openSafeUrl } from './AppDialogProvider';
import { copyPngBlobToClipboard, triggerBlobDownload } from '../utils/shareReceiptImage';

interface MarketingViewProps {
  transactions: Transaction[];
  shopProfile?: ShopProfile;
  brandingSettings?: ShopBrandingSettings;
}

interface CustomContact {
  id: string;
  name: string;
  phone: string;
  lastProduct?: string;
  notes?: string;
  createdAt: string;
}

export const MarketingView: React.FC<MarketingViewProps> = ({
  transactions,
  shopProfile,
  brandingSettings
}) => {
  const { notify, confirmAction } = useAppDialog();
  const canAccess = true;

  // --- CRM CUSTOMERS LOADING & STATE ---
  const [customContacts, setCustomContacts] = useState<CustomContact[]>(() => {
    try {
      const saved = localStorage.getItem('accessory_pro_custom_contacts');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [removedCustomerPhones, setRemovedCustomerPhones] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('accessory_pro_removed_crm_phones');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  if (!canAccess) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-3xl p-8 text-center space-y-4">
        <div className="w-16 h-16 bg-rose-50 dark:bg-rose-500/15 rounded-2xl flex items-center justify-center text-rose-500 border border-rose-200 dark:border-rose-500/35">
          <AlertCircle size={32} />
        </div>
        <div className="space-y-2">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">Permission Denied</h2>
          <p className="text-slate-500 dark:text-slate-400 text-sm max-w-xs mx-auto leading-relaxed">
            You do not have administrative clearance to access the Marketing Cockpit. 
            Contact your supervisor to request permission.
          </p>
        </div>
      </div>
    );
  }

  const [newContactName, setNewContactName] = useState('');
  const [newContactPhone, setNewContactPhone] = useState('');
  const [newContactProduct, setNewContactProduct] = useState('');
  const [newContactNotes, setNewContactNotes] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  // Save manual contacts
  useEffect(() => {
    localStorage.setItem('accessory_pro_custom_contacts', JSON.stringify(customContacts));
  }, [customContacts]);

  // Save removed contacts registry
  useEffect(() => {
    localStorage.setItem('accessory_pro_removed_crm_phones', JSON.stringify(removedCustomerPhones));
  }, [removedCustomerPhones]);

  // Combine customers from real transactions and manual entries
  const allCustomers = useMemo(() => {
    const registry: Record<string, { name: string; phone: string; lastProduct: string; date: string; type: 'auto' | 'manual' }> = {};
    const removedSet = new Set(removedCustomerPhones);

    // 1. Process from transaction history automatically
    transactions.forEach(tx => {
      if (tx.customerPhone) {
        const cleanPhone = tx.customerPhone.replace(/\D/g, '');
        if (cleanPhone && !removedSet.has(cleanPhone)) {
          const existing = registry[cleanPhone];
          // Update only if more recent or if current is empty
          if (!existing) {
            registry[cleanPhone] = {
              name: tx.customerName || 'Valued Customer',
              phone: cleanPhone,
              lastProduct: tx.productName,
              date: new Date(tx.date || Date.now()).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
              type: 'auto'
            };
          }
        }
      }
    });

    // 2. Process manual custom contacts
    customContacts.forEach(c => {
      const cleanPhone = c.phone.replace(/\D/g, '');
      if (cleanPhone && !removedSet.has(cleanPhone)) {
        registry[cleanPhone] = {
          name: c.name,
          phone: cleanPhone,
          lastProduct: c.lastProduct || 'Direct Contact',
          date: new Date(c.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
          type: 'manual'
        };
      }
    });

    return Object.values(registry);
  }, [transactions, customContacts, removedCustomerPhones]);

  // Filtered customer list for display or broadcast selection
  const filteredCustomers = useMemo(() => {
    const lower = searchTerm.trim().toLowerCase();
    if (!lower) return allCustomers;
    return allCustomers.filter(c => 
      c.name.toLowerCase().includes(lower) || 
      c.phone.includes(lower) || 
      c.lastProduct.toLowerCase().includes(lower)
    );
  }, [allCustomers, searchTerm]);

  // --- MARKETING TEMPLATE ENGINE STATE ---
  const [offerTitle, setOfferTitle] = useState('🔥 धमाका ऑफर: Premium Charger & Cables पर भारी छूट! 🔌');
  const [affiliateLink, setAffiliateLink] = useState('https://amzn.to/3XyzExample');
  const [utmSource, setUtmSource] = useState('whatsapp_broadcast');
  const [utmMedium, setUtmMedium] = useState('accessorypro_crm');
  const [imageUrl, setImageUrl] = useState('');
  const [messageBody, setMessageBody] = useState(
    `नमस्ते {Name}! 🙏\n\nशिवाजी मोबाइल की ओर से आपके लिए एक विशेष ऑफर है। चूंकि आपने हाल ही में हमसे {Product} खरीदा था, हम आपको हमारे नए स्टॉक पर स्पेशल डिस्काउंट दे रहे हैं!\n\n👇 *रिव्यू देखें और आर्डर करें:* \n{Link}\n\nये ऑफर सीमित समय के लिए है! जल्दी करें। 🚀`
  );

  // --- ATTACHMENT / TEMPLATE ASSET STATE & ENGINE ---
  interface MarketingAttachment {
    id: string;
    name: string;
    type: string;
    dataUrl: string;
    size: number;
  }

  const [attachments, setAttachments] = useState<MarketingAttachment[]>(() => {
    try {
      const saved = localStorage.getItem('accessory_pro_marketing_attachments');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [activeAttachmentId, setActiveAttachmentId] = useState<string | null>(() => {
    try {
      const saved = localStorage.getItem('accessory_pro_active_attachment_id');
      return saved || null;
    } catch {
      return null;
    }
  });

  const [isCopyingAsset, setIsCopyingAsset] = useState(false);
  const [copyAssetMessage, setCopyAssetMessage] = useState('');

  // Save attachments library dynamically
  useEffect(() => {
    localStorage.setItem('accessory_pro_marketing_attachments', JSON.stringify(attachments));
    if (activeAttachmentId) {
      localStorage.setItem('accessory_pro_active_attachment_id', activeAttachmentId);
    } else {
      localStorage.removeItem('accessory_pro_active_attachment_id');
    }
  }, [attachments, activeAttachmentId]);

  const activeAttachment = useMemo(() => {
    if (!activeAttachmentId) return null;
    return attachments.find(a => a.id === activeAttachmentId) || null;
  }, [attachments, activeAttachmentId]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    processFiles(files);
  };

  const processFiles = (files: FileList) => {
    Array.from(files).forEach(file => {
      if (!['image/jpeg', 'image/png', 'image/jpg', 'application/pdf'].includes(file.type)) {
        notify('केवल JPG, PNG और PDF फॉर्मेट ही सपोर्टेड हैं!', 'warning');
        return;
      }
      if (file.size > 2 * 1024 * 1024) { // 2MB limit to prevent storage overflow
        notify('फाइल का साइज 2MB से कम होना चाहिए ताकि व्हाट्सएप पर भेजने में आसानी हो!', 'warning');
        return;
      }

      const reader = new FileReader();
      reader.onload = (event) => {
        if (event.target?.result) {
          const newAttachment: MarketingAttachment = {
            id: `asset_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
            name: file.name,
            type: file.type,
            dataUrl: event.target.result as string,
            size: file.size
          };
          setAttachments(prev => {
            const updated = [newAttachment, ...prev];
            setActiveAttachmentId(newAttachment.id);
            return updated;
          });
        }
      };
      reader.readAsDataURL(file);
    });
  };

  const copyImageToClipboard = async (dataUrl: string) => {
    try {
      setIsCopyingAsset(true);
      setCopyAssetMessage('');
      
      const response = await fetch(dataUrl);
      const blob = await response.blob();
      
      let pngBlob = blob;
      if (blob.type !== 'image/png') {
        const img = document.createElement('img');
        img.src = dataUrl;
        await new Promise((resolve) => {
          img.onload = resolve;
        });
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0);
        const convertedBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (convertedBlob) {
          pngBlob = convertedBlob;
        }
      }

      const copied = await copyPngBlobToClipboard(pngBlob);
      if (copied) {
        setCopyAssetMessage('📋 इमेज सफलतापूर्वक क्लिपबोर्ड में कॉपी हो गई! व्हाट्सएप चैट पर बस Paste (Ctrl+V) करें।');
      } else {
        await triggerBlobDownload(pngBlob, `Shivaji_Mobile_Offer_${Date.now()}.png`);
        setCopyAssetMessage('💾 क्लिपबोर्ड ब्लॉक है — इमेज सीधे डाउनलोड कर दी गई है! व्हाट्सएप चैट में अटैच करें।');
      }
      setTimeout(() => setCopyAssetMessage(''), 5000);
    } catch {
      try {
        const link = document.createElement('a');
        link.href = dataUrl;
        link.download = `Shivaji_Mobile_Offer_${Date.now()}.png`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      } catch {
        // ignore
      }
      setCopyAssetMessage('💾 इमेज डाउनलोड कर दी गई है! व्हाट्सएप चैट में अटैच करें।');
      setTimeout(() => setCopyAssetMessage(''), 5000);
    } finally {
      setIsCopyingAsset(false);
    }
  };

  const downloadAttachment = (att: MarketingAttachment) => {
    const link = document.createElement('a');
    link.href = att.dataUrl;
    link.download = att.name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    
    setCopyAssetMessage(`💾 "${att.name}" डाउनलोड हो गई है! व्हाट्सएप पर सेंड करने के लिए इसे चैट विंडो में ड्रैग करें।`);
    setTimeout(() => setCopyAssetMessage(''), 5000);
  };

  // --- SELECTION STATE FOR BULK BROADCAST ---
  const [selectedPhones, setSelectedPhones] = useState<string[]>([]);
  const [sentStatus, setSentStatus] = useState<Record<string, boolean>>({});

  // Sync selection list when filtered customers load
  useEffect(() => {
    // Select all by default
    setSelectedPhones(allCustomers.map(c => c.phone));
  }, [allCustomers.length]);

  const toggleSelectAll = () => {
    if (selectedPhones.length === filteredCustomers.length) {
      setSelectedPhones([]);
    } else {
      setSelectedPhones(filteredCustomers.map(c => c.phone));
    }
  };

  const toggleSelectCustomer = (phone: string) => {
    if (selectedPhones.includes(phone)) {
      setSelectedPhones(selectedPhones.filter(p => p !== phone));
    } else {
      setSelectedPhones([...selectedPhones, phone]);
    }
  };

  // Safe phone formatter for WhatsApp Direct
  const formatWhatsAppPhone = (phone: string): string => {
    const clean = phone.replace(/\D/g, '');
    if (!clean) return '';
    if (clean.length === 10) return `91${clean}`;
    if (clean.length === 11 && clean.startsWith('0')) return `91${clean.slice(1)}`;
    if (clean.length >= 12 && clean.startsWith('91')) return clean;
    return clean;
  };

  // Smart UTM Link Builder
  const builtLink = useMemo(() => {
    if (!affiliateLink.trim()) return '';
    try {
      const url = new URL(affiliateLink.trim().startsWith('http') ? affiliateLink.trim() : `https://${affiliateLink.trim()}`);
      url.searchParams.set('utm_source', utmSource);
      url.searchParams.set('utm_medium', utmMedium);
      url.searchParams.set('utm_campaign', 'accessory_promo');
      return url.toString();
    } catch {
      // Fallback if not a perfect URL
      const separator = affiliateLink.includes('?') ? '&' : '?';
      return `${affiliateLink.trim()}${separator}utm_source=${utmSource}&utm_medium=${utmMedium}`;
    }
  }, [affiliateLink, utmSource, utmMedium]);

  // Dynamic preview compiler
  const compileMessage = (customerName: string, lastProduct: string) => {
    let msg = `*${offerTitle.trim()}*\n\n${messageBody}`;
    msg = msg.replace(/{Name}/g, customerName);
    msg = msg.replace(/{Product}/g, lastProduct || 'Accessories');
    msg = msg.replace(/{Link}/g, builtLink);
    return msg;
  };

  const handleAddNewContact = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPhone = newContactPhone.replace(/\D/g, '');
    if (!newContactName.trim() || !cleanPhone) {
      notify('Name and valid phone number are required!', 'warning');
      return;
    }

    const newContact: CustomContact = {
      id: `contact_${Date.now()}`,
      name: newContactName.trim(),
      phone: cleanPhone,
      lastProduct: newContactProduct.trim() || 'Custom Added',
      notes: newContactNotes.trim() || undefined,
      createdAt: new Date().toISOString()
    };

    setCustomContacts([newContact, ...customContacts]);
    setNewContactName('');
    setNewContactPhone('');
    setNewContactProduct('');
    setNewContactNotes('');
    setShowAddForm(false);
  };

  const handleDeleteContact = async (id: string) => {
    const ok = await confirmAction({
      title: 'Remove Contact',
      message: 'Are you sure you want to remove this contact?',
      confirmLabel: 'Remove',
      destructive: true
    });
    if (ok) {
      const contact = customContacts.find(c => c.id === id);
      if (contact) {
        const cleanPhone = contact.phone.replace(/\D/g, '');
        setRemovedCustomerPhones(prev => Array.from(new Set([...prev, cleanPhone])));
      }
      setCustomContacts(customContacts.filter(c => c.id !== id));
    }
  };

  const handleRemoveSelected = async () => {
    if (selectedPhones.length === 0) {
      notify('कृपया पहले हटाने के लिए ग्राहक को सेलेक्ट करें! (Please select at least one customer)', 'warning');
      return;
    }

    const count = selectedPhones.length;
    const confirmMessage = count === 1
      ? 'क्या आप इस चुने गए ग्राहक को CRM लिस्ट से हटाना चाहते हैं?'
      : `क्या आप चुने गए ${count} ग्राहकों को CRM लिस्ट से हटाना चाहते हैं?`;

    const ok = await confirmAction({
      title: 'Remove CRM Customers',
      message: confirmMessage,
      confirmLabel: 'Remove',
      destructive: true
    });
    if (ok) {
      const phonesToRemove = [...selectedPhones];
      
      // 1. Add to removed registry
      setRemovedCustomerPhones(prev => Array.from(new Set([...prev, ...phonesToRemove])));

      // 2. Remove from customContacts if any match
      setCustomContacts(prev => prev.filter(c => !phonesToRemove.includes(c.phone.replace(/\D/g, ''))));

      // 3. Clear selected phones
      setSelectedPhones([]);

      // 4. Reset active dispatch if running
      if (currentDispatchIndex !== null) {
        setCurrentDispatchIndex(null);
      }
    }
  };

  const handleRemoveSingleCustomer = async (phone: string, name: string) => {
    const ok = await confirmAction({
      title: 'Remove Customer',
      message: `क्या आप "${name}" (${phone}) को CRM लिस्ट से हटाना चाहते हैं?`,
      confirmLabel: 'Remove',
      destructive: true
    });
    if (ok) {
      const cleanPhone = phone.replace(/\D/g, '');
      setRemovedCustomerPhones(prev => Array.from(new Set([...prev, cleanPhone])));
      setCustomContacts(prev => prev.filter(c => c.phone.replace(/\D/g, '') !== cleanPhone));
      setSelectedPhones(prev => prev.filter(p => p !== cleanPhone));
      if (currentDispatchIndex !== null) {
        setCurrentDispatchIndex(null);
      }
    }
  };

  // --- SMART DISPATCHER (Queue Runner) ---
  const [currentDispatchIndex, setCurrentDispatchIndex] = useState<number | null>(null);

  const activeDispatchQueue = useMemo(() => {
    return filteredCustomers.filter(c => selectedPhones.includes(c.phone));
  }, [filteredCustomers, selectedPhones]);

  const handleLaunchWhatsAppForCustomer = async (customer: typeof allCustomers[0]) => {
    const formattedPhone = formatWhatsAppPhone(customer.phone);
    const textMessage = compileMessage(customer.name, customer.lastProduct);
    
    // Auto-copy image attachment to clipboard or trigger PDF download
    if (activeAttachment) {
      if (!activeAttachment.type.includes('pdf')) {
        setCopyAssetMessage('🔄 फोटो कॉपी की जा रही है... (Copying image...)');
        try {
          const response = await fetch(activeAttachment.dataUrl);
          const blob = await response.blob();
          
          let pngBlob = blob;
          if (blob.type !== 'image/png') {
            const img = document.createElement('img');
            img.src = activeAttachment.dataUrl;
            await new Promise((resolve) => {
              img.onload = resolve;
            });
            const canvas = document.createElement('canvas');
            canvas.width = img.width;
            canvas.height = img.height;
            const ctx = canvas.getContext('2d');
            ctx?.drawImage(img, 0, 0);
            const convertedBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
            if (convertedBlob) {
              pngBlob = convertedBlob;
            }
          }

          const copied = await copyPngBlobToClipboard(pngBlob);
          if (copied) {
            setCopyAssetMessage('✨ 1-Click Magic: फोटो और संदेश दोनों तैयार हैं! व्हाट्सएप खुलने पर बस Paste (Ctrl+V) करें!');
          } else {
            downloadAttachment(activeAttachment);
            setCopyAssetMessage('💾 फोटो डाउनलोड हो गई है और व्हाट्सएप खुल रहा है! चैट में सीधे अटैच करें।');
          }
        } catch {
          downloadAttachment(activeAttachment);
          setCopyAssetMessage('💾 फोटो डाउनलोड हो गई है! व्हाट्सएप चैट में अटैच करें।');
        }
      } else {
        // PDF Auto-download helper
        downloadAttachment(activeAttachment);
      }
    }

    // Launch WhatsApp tab externally via https://wa.me/...
    const waUrl = `https://wa.me/${formattedPhone}?text=${encodeURIComponent(textMessage)}`;
    openSafeUrl(waUrl);
    
    // Mark as sent in state
    setSentStatus(prev => ({ ...prev, [customer.phone]: true }));
  };

  const handleStartSequentialDispatch = () => {
    if (activeDispatchQueue.length === 0) {
      notify("Please select at least one customer to dispatch!", "warning");
      return;
    }
    setCurrentDispatchIndex(0);
  };

  const handleNextDispatch = () => {
    if (currentDispatchIndex === null) return;
    
    // Launch current
    const customer = activeDispatchQueue[currentDispatchIndex];
    if (customer) {
      handleLaunchWhatsAppForCustomer(customer);
    }

    // Move next or end
    if (currentDispatchIndex + 1 < activeDispatchQueue.length) {
      setCurrentDispatchIndex(currentDispatchIndex + 1);
    } else {
      // Completed queue
      setCurrentDispatchIndex(null);
      notify("Broadcast loop finished! All selected customer chats were opened.", "success");
    }
  };

  const handleSkipDispatch = () => {
    if (currentDispatchIndex === null) return;
    if (currentDispatchIndex + 1 < activeDispatchQueue.length) {
      setCurrentDispatchIndex(currentDispatchIndex + 1);
    } else {
      setCurrentDispatchIndex(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* HEADER SECTION (EXPERT PRO LEVEL) */}
      <div className="bg-gradient-to-r from-[#1E1B4B] to-[#0F172A] border border-[#312E81] rounded-2xl p-5 relative overflow-hidden">
        <div className="absolute top-0 right-0 p-6 opacity-10">
          <Sparkles size={120} className="text-[#818CF8]" />
        </div>
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-[#818CF8]/10 border border-[#818CF8]/30 rounded-xl flex items-center justify-center">
            <Megaphone className="text-[#818CF8]" size={20} />
          </div>
          <div>
            <h2 className="text-sm font-display font-bold text-white tracking-wide uppercase">WhatsApp Marketing &amp; Offer Poster</h2>
            <p className="text-[10px] text-slate-300 font-mono">Generate AI Hinglish offers, branded PNG posters &amp; safe customer broadcasts</p>
          </div>
        </div>
      </div>

      {/* FREE AI MARKETING & OFFER POSTER GENERATOR */}
      <AiOfferPosterStudio
        shopProfile={shopProfile}
        brandingSettings={brandingSettings}
        onUseInCampaign={(title, message) => {
          setOfferTitle(title);
          setMessageBody(message);
          notify('AI offer loaded into Customer Broadcast Composer below!', 'success');
        }}
      />

      {/* SEO & MARKETING SPECIALIST INSIGHTS (Hindi/English High-Converting advice) */}
      <div className="bg-[#111827] border border-[#1F2937] rounded-2xl p-4 space-y-3.5">
        <div className="flex items-center gap-2 border-b border-[#1F2937] pb-2">
          <Sparkles className="text-amber-700 dark:text-amber-400" size={16} />
          <h3 className="text-xs font-bold text-slate-900 dark:text-white">Marketing Expert & SEO Secret Tips (कस्टमर को आर्डर के लिए मनाएं)</h3>
        </div>
        
        <div className="grid grid-cols-1 gap-3 text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
          <div className="bg-slate-100 dark:bg-slate-800 border border-[#2B344D] p-3 rounded-xl flex gap-2.5">
            <div className="w-5 h-5 bg-teal-50 dark:bg-teal-500/15 rounded-full flex items-center justify-center shrink-0">
              <span className="text-teal-700 dark:text-teal-300 font-bold text-[9px]">1</span>
            </div>
            <div>
              <p className="font-bold text-slate-900 dark:text-white">Personalization Conversion Booster (दोगुनी बिक्री का फार्मूला):</p>
              <p className="text-slate-500 dark:text-slate-400 mt-1">
                बिना नाम के बल्क मैसेज स्पैम लगते हैं। हमारे ऑटो-प्लेसहोलल्डर <code className="bg-white dark:bg-[#111827] text-amber-700 dark:text-amber-400 px-1 py-0.5 rounded font-mono text-[9.5px] font-bold">{"{Name}"}</code> का उपयोग करें जिससे प्रत्येक ग्राहक को लगेगा कि यह संदेश केवल उनके लिए लिखा गया है!
              </p>
            </div>
          </div>

          <div className="bg-slate-100 dark:bg-slate-800 border border-[#2B344D] p-3 rounded-xl flex gap-2.5">
            <div className="w-5 h-5 bg-blue-50 dark:bg-blue-500/15 rounded-full flex items-center justify-center shrink-0">
              <span className="text-blue-600 dark:text-blue-400 font-bold text-[9px]">2</span>
            </div>
            <div>
              <p className="font-bold text-slate-900 dark:text-white">Safe Sequential Sending (व्हाट्सएप अकाउंट बैन होने से बचाएं):</p>
              <p className="text-slate-500 dark:text-slate-400 mt-1">
                मेटा (WhatsApp) किसी भी बाहरी ऑटो-बल्क स्क्रिप्ट को तुरंत ब्लॉक कर देता है। इसीलिए हमारा **"Sequential Dispatch"** टूल पूरी तरह सुरक्षित (100% Account Safe) है। यह वन-बाय-वन चैट लोड करता है जो रियल मानवीय गतिविधि जैसा व्यवहार करता है।
              </p>
            </div>
          </div>

          <div className="bg-slate-100 dark:bg-slate-800 border border-[#2B344D] p-3 rounded-xl flex gap-2.5">
            <div className="w-5 h-5 bg-[#A855F7]/10 rounded-full flex items-center justify-center shrink-0">
              <span className="text-[#A855F7] font-bold text-[9px]">3</span>
            </div>
            <div>
              <p className="font-bold text-slate-900 dark:text-white">Affiliate URL Optimization (लिंक को आकर्षक और SEO फ्रेंडली बनाएं):</p>
              <p className="text-slate-500 dark:text-slate-400 mt-1">
                लंबे कड़वे एफिलिएट लिंक्स को कस्टम यूआरएल में बदलें (जैसे Amazon Short URL `amzn.to` का उपयोग करें)। हमने इस टूल में **UTM Trackers** जोड़े हैं, जिससे आपको पता चलेगा कि कितने आर्डर आपके व्हाट्सएप अभियान से आए हैं!
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* COMPOSER PANEL */}
      <div className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-4">
        <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-2">
          <Megaphone size={14} className="text-blue-600 dark:text-blue-400" />
          अभियान और मैसेज बनाएं (Compose Campaign)
        </h3>

        <div className="space-y-3.5">
          {/* Campaign Subject */}
          <div>
            <label className="block text-[10px] uppercase font-mono text-slate-500 dark:text-slate-400 font-bold mb-1.5">मैसेज हेडिंग (Offer Headline)*</label>
            <input 
              type="text" 
              value={offerTitle}
              onChange={(e) => setOfferTitle(e.target.value)}
              placeholder="e.g. 🔥 धमाका ऑफर: Premium Charger पर छूट!" 
              className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-sans"
            />
          </div>

          {/* Affiliate URL */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] uppercase font-mono text-slate-500 dark:text-slate-400 font-bold mb-1.5">एफिलिएट / प्रोडक्ट लिंक (Affiliate or Store Link)*</label>
              <div className="relative">
                <Link2 size={12} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
                <input 
                  type="text" 
                  value={affiliateLink}
                  onChange={(e) => setAffiliateLink(e.target.value)}
                  placeholder="e.g. https://amzn.to/3XyzExample" 
                  className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] uppercase font-mono text-slate-500 dark:text-slate-400 font-bold mb-1.5">ट्रैकिंग टैग (UTM Source - SEO Best Practice)</label>
              <input 
                type="text" 
                value={utmSource}
                onChange={(e) => setUtmSource(e.target.value)}
                placeholder="whatsapp_broadcast" 
                className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-700 dark:text-slate-300 focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-mono"
              />
            </div>
          </div>

          {/* DYNAMIC PROMOTIONAL TEMPLATE & ATTACHMENT ASSETS (PNG, JPG, PDF) */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-3.5 rounded-xl space-y-3">
            <div className="flex justify-between items-center">
              <label className="block text-[10px] uppercase font-mono text-slate-500 dark:text-slate-400 font-bold">
                क्रिएटिव टेम्पलेट / ऑफर इमेज / पीडीएफ अटैचमेंट (PNG, JPG, PDF - Max 2MB)*
              </label>
              <span className="text-[9px] text-slate-500 dark:text-slate-400 font-mono">Creative Media Desk</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Drag and Drop Zone */}
              <div 
                className="border-2 border-dashed border-slate-200 dark:border-slate-800 hover:border-[#5B8DEF]/60 rounded-xl p-4 flex flex-col items-center justify-center gap-2 cursor-pointer transition-all bg-slate-100/80 dark:bg-[#090D16] group"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (e.dataTransfer.files) {
                    processFiles(e.dataTransfer.files);
                  }
                }}
                onClick={() => document.getElementById('promo-file-upload')?.click()}
              >
                <input 
                  id="promo-file-upload"
                  type="file" 
                  accept="image/png, image/jpeg, image/jpg, application/pdf"
                  className="hidden" 
                  onChange={handleFileUpload}
                />
                <UploadCloud className="text-slate-500 dark:text-slate-400 group-hover:text-[#5B8DEF] transition-colors" size={22} />
                <div className="text-center">
                  <p className="text-[11px] font-bold text-slate-800 dark:text-slate-100">फाइल सेलेक्ट करें या यहाँ ड्रैग करें</p>
                  <p className="text-[9px] text-slate-500 dark:text-slate-400 mt-0.5">JPG, PNG, or PDF format up to 2MB</p>
                </div>
              </div>

              {/* Active Attachment Panel */}
              <div className="bg-slate-100/80 dark:bg-[#090D16] rounded-xl p-3 border border-slate-200 dark:border-slate-800 flex flex-col justify-between min-h-[90px]">
                {activeAttachment ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        {activeAttachment.type.includes('pdf') ? (
                          <FileText className="text-red-700 dark:text-red-400 shrink-0" size={15} />
                        ) : (
                          <Image className="text-blue-600 dark:text-blue-400 shrink-0" size={15} />
                        )}
                        <span className="text-[11px] text-slate-900 dark:text-white font-medium truncate" title={activeAttachment.name}>
                          {activeAttachment.name}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setAttachments(attachments.filter(a => a.id !== activeAttachment.id));
                          setActiveAttachmentId(null);
                        }}
                        className="text-slate-500 dark:text-slate-400 hover:text-red-400 transition-colors"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      {!activeAttachment.type.includes('pdf') && (
                        <div className="w-10 h-10 rounded border border-slate-200 dark:border-slate-800 overflow-hidden shrink-0 bg-slate-100/90 dark:bg-slate-900/60">
                          <img 
                            src={activeAttachment.dataUrl} 
                            alt="Promo Thumbnail" 
                            className="w-full h-full object-cover"
                          />
                        </div>
                      )}
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">
                        <p className="font-mono">Size: {(activeAttachment.size / 1024).toFixed(1)} KB</p>
                        <p className="mt-0.5 font-bold text-blue-600 dark:text-blue-400 uppercase">Format: {activeAttachment.type.split('/')[1]}</p>
                      </div>
                    </div>

                    <div className="flex gap-2 pt-1">
                      {!activeAttachment.type.includes('pdf') && (
                        <button
                          type="button"
                          disabled={isCopyingAsset}
                          onClick={() => copyImageToClipboard(activeAttachment.dataUrl)}
                          className="flex-1 bg-blue-50 dark:bg-blue-500/15 hover:bg-blue-100 dark:hover:bg-blue-500/25 border border-blue-200 dark:border-blue-500/40 text-blue-600 dark:text-blue-400 text-[10px] font-bold py-1 px-2.5 rounded-lg flex items-center justify-center gap-1 transition-all"
                        >
                          <Copy size={10} />
                          {isCopyingAsset ? 'Copying...' : 'Copy Image to Clipboard'}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => downloadAttachment(activeAttachment)}
                        className="flex-1 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[10px] font-bold py-1 px-2.5 rounded-lg flex items-center justify-center gap-1 transition-all"
                      >
                        <Download size={10} />
                        Download Template
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center h-full text-center text-slate-500 dark:text-slate-400 py-2">
                    <Paperclip size={16} className="mb-1 text-gray-600" />
                    <p className="text-[10px] font-medium">कोई अटैचमेंट सिलेक्टेड नहीं है</p>
                    <p className="text-[9px] text-gray-600 mt-0.5">ऑफर बैनर या प्राइस लिस्ट यहाँ अपलोड करें</p>
                  </div>
                )}
              </div>
            </div>

            {/* Notification message */}
            {copyAssetMessage && (
              <div className="bg-indigo-950/40 border border-indigo-900/60 rounded-xl p-2 flex items-center gap-2">
                <CheckCircle className="text-emerald-700 dark:text-emerald-400 shrink-0" size={13} />
                <span className="text-[10px] text-indigo-200 font-medium">{copyAssetMessage}</span>
              </div>
            )}

            {/* Instruction hints */}
            {activeAttachment && (
              <div className="bg-[#1C1F2E]/60 border border-[#2B344D]/50 rounded-xl p-2.5 text-[10px] text-slate-500 dark:text-slate-400">
                <p className="font-bold text-slate-900 dark:text-white flex items-center gap-1">
                  <AlertCircle className="text-amber-700 dark:text-amber-400 shrink-0" size={12} />
                  1-Click Magic (फोटो और संदेश एक साथ भेजने की गाइड):
                </p>
                <div className="mt-1 font-sans text-slate-700 dark:text-slate-300 pl-4 list-decimal space-y-1">
                  {activeAttachment.type.includes('pdf') ? (
                    <>
                      <p>1. जब आप नीचे लिस्ट से <strong className="text-emerald-700 dark:text-emerald-400">"भेजें (Send)"</strong> पर क्लिक करेंगे, तो PDF फ़ाइल अपने आप डाउनलोड हो जाएगी।</p>
                      <p>2. इसके तुरंत बाद ग्राहक का व्हाट्सएप चैट बॉक्स अपने आप खुल जाएगा जिसमें ऑफर का टेक्स्ट पहले से लिखा होगा।</p>
                      <p>3. आपको बस व्हाट्सएप चैट में डाउनलोड की गई PDF को ड्रैग-ड्रॉप करके सेंड कर देना है!</p>
                    </>
                  ) : (
                    <>
                      <p>1. जब आप नीचे लिस्ट से <strong className="text-emerald-700 dark:text-emerald-400">"भेजें (Send)"</strong> पर क्लिक करेंगे, तो आपकी अपलोड की गई फोटो (PNG/JPG) **अपने आप** कॉपी हो जाएगी!</p>
                      <p>2. इसके तुरंत बाद ग्राहक का व्हाट्सएप चैट बॉक्स अपने आप खुल जाएगा जिसमें ऑफर का टेक्स्ट पहले से भरा होगा।</p>
                      <p>3. आपको बस व्हाट्सएप के मेसेज बॉक्स में जाकर <kbd className="bg-slate-800 text-slate-100 px-1 py-0.5 rounded font-mono text-[9px] font-bold">Ctrl + V</kbd> (या मोबाइल पर Paste) दबाना है और फोटो अपने आप वहां आ जाएगी! फिर सेंड दबा दें।</p>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* History asset library */}
            {attachments.length > 1 && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                <p className="text-[9px] uppercase font-mono text-slate-500 dark:text-slate-400 font-bold mb-1.5">Asset Library (पहले अपलोड की गई फाइलें):</p>
                <div className="flex gap-2 overflow-x-auto pb-1 max-w-full">
                  {attachments.map(att => (
                    <button
                      key={att.id}
                      type="button"
                      onClick={() => setActiveAttachmentId(att.id)}
                      className={`px-2 py-1 rounded-lg border text-[9px] font-mono shrink-0 flex items-center gap-1 transition-all ${
                        att.id === activeAttachmentId 
                          ? 'bg-blue-50 dark:bg-blue-500/15 border-[#5B8DEF] text-blue-600 dark:text-blue-400' 
                          : 'bg-slate-100/80 dark:bg-[#090D16] border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:border-gray-500'
                      }`}
                    >
                      {att.type.includes('pdf') ? <FileText size={8} /> : <Image size={8} />}
                      <span className="max-w-[100px] truncate">{att.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Dynamic Message Body */}
          <div>
            <div className="flex justify-between items-center mb-1.5">
              <label className="block text-[10px] uppercase font-mono text-slate-500 dark:text-slate-400 font-bold">मैसेज की रूपरेखा (Message Body with tags)*</label>
              <div className="flex gap-2">
                <span className="text-[8.5px] bg-[#1E293B] text-amber-700 dark:text-amber-400 px-1.5 py-0.5 rounded font-mono font-bold">{"{Name}"} = ग्राहक का नाम</span>
                <span className="text-[8.5px] bg-[#1E293B] text-emerald-700 dark:text-emerald-400 px-1.5 py-0.5 rounded font-mono font-bold">{"{Product}"} = पिछली खरीदारी</span>
              </div>
            </div>
            <textarea 
              rows={5}
              value={messageBody}
              onChange={(e) => setMessageBody(e.target.value)}
              className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-sans leading-relaxed"
            />
          </div>

          {/* Real-time Dynamic Live Preview */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 relative overflow-hidden">
            <span className="absolute top-2 right-2 text-[8px] font-mono font-bold bg-[#25D366]/20 text-[#25D366] px-1.5 py-0.5 rounded uppercase tracking-wider">LIVE WhatsApp Preview</span>
            <p className="text-[9px] font-mono text-slate-500 dark:text-slate-400 uppercase tracking-widest font-bold mb-2">Message Preview (Rajesh Kumar के लिए):</p>
            <div className="bg-[#0B141A] rounded-xl p-3 border border-emerald-950/40 text-xs text-slate-800 dark:text-slate-100 font-sans whitespace-pre-wrap leading-relaxed shadow-inner max-h-[160px] overflow-y-auto">
              {compileMessage("Rajesh Kumar", "SuperCharge 65W GaN Fast Charger")}
            </div>
          </div>
        </div>
      </div>

      {/* DISPATCH QUEUE CONTROL BANNER */}
      {currentDispatchIndex !== null && activeDispatchQueue[currentDispatchIndex] && (
        <div className="bg-emerald-50 dark:bg-gradient-to-r dark:from-emerald-950 dark:to-[#090D16] border border-emerald-200 dark:border-emerald-800 rounded-2xl p-4 space-y-3 shadow-xl animate-pulse">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-2.5 h-2.5 bg-emerald-500 rounded-full animate-ping"></div>
              <span className="text-xs font-bold text-slate-900 dark:text-white uppercase font-mono tracking-wider">Active Broadcast Sequence</span>
            </div>
            <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-mono font-bold">
              Progress: {currentDispatchIndex + 1} / {activeDispatchQueue.length}
            </span>
          </div>

          <div className="bg-white dark:bg-[#090D16]/60 p-3 rounded-xl border border-emerald-200 dark:border-emerald-900/30 flex justify-between items-center">
            <div>
              <p className="text-xs text-slate-800 dark:text-slate-100 font-bold">{activeDispatchQueue[currentDispatchIndex].name}</p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono mt-0.5">📞 {activeDispatchQueue[currentDispatchIndex].phone} | Item: {activeDispatchQueue[currentDispatchIndex].lastProduct}</p>
            </div>
            <span className="text-[10px] bg-emerald-950 text-emerald-300 font-mono px-2 py-0.5 rounded-md font-bold">NEXT UP</span>
          </div>

          <div className="flex gap-2">
            <button
              onClick={handleNextDispatch}
              className="flex-1 bg-[#25D366] hover:bg-[#20ba5a] text-[#0F1117] font-extrabold text-xs py-2.5 rounded-xl flex items-center justify-center gap-1.5 transition-all active:scale-[0.98]"
            >
              <Share2 size={13} />
              Launch & Next
            </button>
            <button
              onClick={handleSkipDispatch}
              className="bg-slate-100 dark:bg-slate-800 border border-[#2B344D] hover:bg-slate-800 text-gray-300 font-semibold text-xs px-4 rounded-xl transition-all"
            >
              Skip
            </button>
            <button
              onClick={() => setCurrentDispatchIndex(null)}
              className="bg-red-950/50 hover:bg-red-900/40 text-red-700 dark:text-red-400 border border-red-900/30 font-semibold text-xs px-3 rounded-xl transition-all"
            >
              Stop
            </button>
          </div>
        </div>
      )}

      {/* CRM CLIENT DIRECTORY */}
      <div className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Users size={14} className="text-[#818CF8]" />
              कस्टमर संपर्क लिस्ट (Customer CRM Directory)
            </h3>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono">Total Directory: {allCustomers.length} Customers</p>
          </div>

          <div className="flex gap-2">
            <button
              onClick={() => setShowAddForm(!showAddForm)}
              className="bg-blue-50 dark:bg-blue-500/15 hover:bg-blue-100 dark:hover:bg-blue-500/25 border border-blue-200 dark:border-blue-500/40 text-blue-600 dark:text-blue-400 text-[10px] font-bold px-3 py-1.5 rounded-xl flex items-center gap-1 transition-all"
            >
              {showAddForm ? <X size={12} /> : <Plus size={12} />}
              Add Contact
            </button>
          </div>
        </div>

        {/* Dynamic add form */}
        {showAddForm && (
          <form onSubmit={handleAddNewContact} className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-3.5 rounded-xl space-y-3">
            <h4 className="text-[11px] font-bold text-slate-900 dark:text-white">नया ग्राहक संपर्क जोड़ें</h4>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[9px] uppercase font-mono text-slate-500 dark:text-slate-400 mb-1">Name *</label>
                <input 
                  type="text" 
                  required
                  placeholder="e.g. Ramesh Kumar"
                  value={newContactName}
                  onChange={(e) => setNewContactName(e.target.value)}
                  className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[9px] uppercase font-mono text-slate-500 dark:text-slate-400 mb-1">WhatsApp / Phone *</label>
                <input 
                  type="tel" 
                  required
                  placeholder="e.g. 9876543210"
                  value={newContactPhone}
                  onChange={(e) => setNewContactPhone(e.target.value.replace(/\D/g, '').slice(0, 12))}
                  className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[9px] uppercase font-mono text-slate-500 dark:text-slate-400 mb-1">Item Purchased (optional)</label>
                <input 
                  type="text" 
                  placeholder="e.g. Fast Charger"
                  value={newContactProduct}
                  onChange={(e) => setNewContactProduct(e.target.value)}
                  className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[9px] uppercase font-mono text-slate-500 dark:text-slate-400 mb-1">Additional Notes</label>
                <input 
                  type="text" 
                  placeholder="e.g. Regular Client"
                  value={newContactNotes}
                  onChange={(e) => setNewContactNotes(e.target.value)}
                  className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <button
              type="submit"
              className="w-full bg-[#5B8DEF] hover:bg-[#477be0] text-slate-900 font-extrabold text-[11px] py-2 rounded-lg transition-all"
            >
              सुरक्षित करें (Save Customer)
            </button>
          </form>
        )}

        {/* Search & Bulk Trigger Bar */}
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search size={12} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
            <input 
              type="text"
              placeholder="Search by customer name, phone, item..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl pl-8.5 pr-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none"
            />
          </div>

          <button
            onClick={handleStartSequentialDispatch}
            disabled={activeDispatchQueue.length === 0}
            className="bg-emerald-500 hover:bg-emerald-600 disabled:opacity-40 text-[#0F1117] font-extrabold text-xs px-4 rounded-xl flex items-center gap-1.5 transition-all shadow-md shadow-emerald-500/10 active:scale-95 whitespace-nowrap"
          >
            <Megaphone size={13} />
            Start Broadcast
          </button>
        </div>

        {/* Directory List */}
        {filteredCustomers.length === 0 ? (
          <div className="text-center py-8 bg-white dark:bg-[#111827] border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
            <Users size={32} className="text-gray-600 mx-auto mb-2" />
            <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">कोई कस्टमर रिकॉर्ड नहीं मिला।</p>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">POS टर्मिनल में रसीद बनाते समय नंबर डालने पर वह यहां ऑटो-सेव हो जाएगा।</p>
          </div>
        ) : (
          <div className="space-y-2 max-h-[350px] overflow-y-auto pr-1">
            {/* Header select helper & Bulk Remove */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[9px] text-slate-500 dark:text-slate-400 font-mono uppercase tracking-wider px-2.5">
              <div className="flex items-center gap-2.5">
                <button 
                  type="button"
                  onClick={toggleSelectAll}
                  className="flex items-center gap-1.5 text-blue-600 dark:text-blue-400 hover:text-[#7ba5f5] font-bold focus:outline-none cursor-pointer"
                >
                  <input 
                    type="checkbox" 
                    checked={selectedPhones.length === filteredCustomers.length && filteredCustomers.length > 0} 
                    onChange={toggleSelectAll}
                    className="rounded border-slate-200 dark:border-slate-800 text-blue-600 dark:text-blue-400 cursor-pointer" 
                  />
                  <span>{selectedPhones.length === filteredCustomers.length && filteredCustomers.length > 0 ? 'Deselect All' : 'Select All'}</span>
                </button>

                {/* Remove Selected Button next to Select All */}
                <button
                  type="button"
                  onClick={handleRemoveSelected}
                  disabled={selectedPhones.length === 0}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[9px] font-bold transition-all cursor-pointer ${
                    selectedPhones.length > 0
                      ? 'bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-500/35 active:scale-95 shadow-sm'
                      : 'bg-white dark:bg-[#111827] text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-800 opacity-50 cursor-not-allowed'
                  }`}
                  title="सेलेक्ट किए गए ग्राहकों को CRM से हटाएं (Remove selected)"
                >
                  <Trash2 size={11} className={selectedPhones.length > 0 ? 'text-rose-400' : 'text-gray-500'} />
                  <span>Remove {selectedPhones.length > 0 ? `(${selectedPhones.length})` : ''}</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                {removedCustomerPhones.length > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await confirmAction({
                        title: 'Restore CRM Contacts',
                        message: `क्या आप पहले हटाए गए ${removedCustomerPhones.length} ग्राहकों को वापस CRM लिस्ट में लाना चाहते हैं?`,
                        confirmLabel: 'Restore All'
                      });
                      if (ok) {
                        setRemovedCustomerPhones([]);
                      }
                    }}
                    className="text-[9px] text-slate-500 dark:text-slate-400 hover:text-amber-400 underline font-mono cursor-pointer transition-colors"
                    title="हटाए गए कस्टमर को वापस रीस्टोर करें"
                  >
                    Restore ({removedCustomerPhones.length})
                  </button>
                )}
                <span>{filteredCustomers.length} records found</span>
              </div>
            </div>

            {filteredCustomers.map((customer, idx) => {
              const isSelected = selectedPhones.includes(customer.phone);
              const isSent = sentStatus[customer.phone];
              return (
                <div 
                  key={customer.phone}
                  className={`bg-white dark:bg-[#111827] border rounded-xl p-3 flex items-center justify-between transition-all ${
                    isSelected ? 'border-slate-200 dark:border-slate-800' : 'border-transparent opacity-60'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <input 
                      type="checkbox" 
                      checked={isSelected}
                      onChange={() => toggleSelectCustomer(customer.phone)}
                      className="rounded border-slate-200 dark:border-slate-800 text-blue-600 dark:text-blue-400 focus:ring-0 focus:ring-offset-0 cursor-pointer"
                    />

                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs text-slate-900 dark:text-white font-bold">{customer.name}</span>
                        {customer.type === 'manual' ? (
                          <span className="text-[8px] bg-indigo-950 text-indigo-400 border border-indigo-900/40 px-1 py-0.2 rounded font-mono font-bold uppercase">Manual</span>
                        ) : (
                          <span className="text-[8px] bg-slate-800 text-gray-400 px-1 py-0.2 rounded font-mono font-bold uppercase">Auto-CRM</span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-500 dark:text-slate-400 mt-1 font-mono">
                        <span className="text-blue-600 dark:text-blue-400">📞 {customer.phone}</span>
                        <span className="text-gray-600">•</span>
                        <span>Item: <strong className="text-slate-700 dark:text-slate-300 font-medium">{customer.lastProduct}</strong></span>
                        <span className="text-gray-600">•</span>
                        <span>Saved: {customer.date}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {isSent && (
                      <span className="text-[9px] text-teal-700 dark:text-teal-300 font-mono flex items-center gap-0.5 bg-[#142d2a] border border-[#19403c] px-1.5 py-0.5 rounded-lg">
                        <UserCheck size={10} />
                        Sent
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => handleLaunchWhatsAppForCustomer(customer)}
                      className="bg-[#25D366]/10 hover:bg-[#25D366]/20 border border-[#25D366]/30 text-[#25D366] text-[10px] font-bold px-2.5 py-1 rounded-lg flex items-center gap-1 active:scale-95 transition-all cursor-pointer"
                    >
                      <Share2 size={11} />
                      भेजें (Send)
                    </button>
                    
                    <button
                      type="button"
                      onClick={() => handleRemoveSingleCustomer(customer.phone, customer.name)}
                      className="text-slate-500 dark:text-slate-400 hover:text-red-400 hover:bg-rose-100 dark:hover:bg-rose-500/25 p-1.5 rounded-lg transition-all cursor-pointer"
                      title={`"${customer.name}" को CRM से हटाएं (Remove)`}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* STRATEGY RECOMMENDATIONS BLOCK */}
      <div className="bg-[#111827] border border-[#1F2937] rounded-2xl p-4 space-y-3">
        <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
          <HelpCircle size={14} className="text-amber-700 dark:text-amber-400" />
          Frequently Asked Questions & Marketing Guide
        </h3>
        
        <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-2.5 leading-relaxed">
          <div>
            <p className="font-bold text-slate-900 dark:text-white">Q1: व्हाट्सएप ब्रॉडकास्ट लिस्ट का उपयोग कैसे करें?</p>
            <p className="mt-0.5">
              व्हाट्सएप में एक *New Broadcast* लिस्ट बनाएं और अपने सभी शिवाजी मोबाइल ग्राहकों के नंबर जोड़ें। जब आप वहां एक बार में मैसेज भेजेंगे, तो वह सभी के पास व्यक्तिगत (personal) चैट की तरह डिलीवर होगा। लेकिन ध्यान रहे, मैसेज केवल तभी डिलीवर होगा जब आपका नंबर ग्राहकों के फोन में सेव होगा। इसीलिए ग्राहकों को रसीद भेजते समय शिवाजी मोबाइल का नंबर सेव करने की सलाह दें!
            </p>
          </div>
          <div>
            <p className="font-bold text-slate-900 dark:text-white">Q2: क्या मैं इमेज रसीद को भी मार्केटिंग के साथ भेज सकता हूँ?</p>
            <p className="mt-0.5">
              हाँ! जब आप "Send (भेजें)" पर क्लिक करते हैं, तो व्हाट्सएप डायरेक्ट चैट खुलती है। आप ऑफर का टेक्स्ट वहां पेस्ट करें, और अपनी गैलरी से प्रोडक्ट इमेज या रसीद अटैच कर दें। दोनों को एक साथ भेजना आपके ब्रांड को 100% ऑथेंटिक बनाता है।
            </p>
          </div>
          <div>
            <p className="font-bold text-slate-900 dark:text-white">Q3: एफिलिएट मार्केटिंग और ऑफर्स से कमाई कैसे बढ़ाएं?</p>
            <p className="mt-0.5">
              दुकान पर आने वाले ग्राहकों को जो प्रोडक्ट्स अभी उपलब्ध नहीं हैं (जैसे हाई-एंड स्मार्टवॉच या ब्लूटूथ स्पीकर), उन्हें अमेज़न एफिलिएट लिंक देकर कहें कि "सर, ये आइटम ऑनलाइन बेस्ट है, इसे मेरे रेकमेंडेशन लिंक से मंगवाएं, बेस्ट वारंटी मिलेगी।" ग्राहक के लिंक से ख़रीदने पर आपको भारी कमीशन मिलेगा!
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
