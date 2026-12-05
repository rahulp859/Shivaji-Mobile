import React, { useState, useMemo, useEffect } from 'react';
import html2canvas from 'html2canvas';
import { Product, Transaction, Category, MOBILE_BRANDS } from '../types';
import { CategoryIcon } from './CategoryIcon';
import { User } from 'firebase/auth';
import { LocalSnapshot } from '../lib/localDb';
import { escapeHtml } from '../utils/security';
import { 
  TrendingUp, 
  TrendingDown, 
  AlertTriangle, 
  Search,
  Package, 
  ShoppingBag, 
  IndianRupee, 
  PlusCircle, 
  CheckCircle2, 
  X, 
  ChevronRight, 
  Info,
  Wrench,
  RotateCcw,
  ShieldAlert,
  Printer,
  Copy,
  Share2,
  Download,
  Upload,
  Smartphone,
  Database,
  Save,
  Trash2,
  ChevronLeft,
  Cloud,
  LogIn,
  LogOut,
  RefreshCw,
  HardDrive,
  History,
  ShieldCheck,
  Clock
} from 'lucide-react';

interface DashboardViewProps {
  isAdmin?: boolean;
  products: Product[];
  transactions: Transaction[];
  categories: Category[];
  addTransaction: (tx: Omit<Transaction, 'id' | 'date'>) => void;
  updateProduct: (id: string, updatedFields: Partial<Product>) => void;
  setActiveTab: (tab: string) => void;
  setSelectedProductForEdit?: (product: Product) => void;
  restoreDatabase: (newCategories: Category[], newProducts: Product[], newTransactions: Transaction[]) => void;
  markAsSynced?: () => void;
  // Local Desktop DB Props
  snapshots?: LocalSnapshot[];
  createManualSnapshot?: (label?: string) => Promise<any>;
  restoreFromSnapshot?: (id: string) => Promise<boolean>;
  removeSnapshot?: (id: string) => Promise<boolean>;
  exportLocalBackup?: (storeName?: string) => void;
  exportEncryptedBackup?: (password: string) => Promise<any>;
  restoreEncryptedBackup?: (encryptedData: string, password: string) => Promise<boolean>;
  checkDbIntegrity?: () => Promise<boolean>;
  dbStats?: {
    storageType: string;
    usageEstimateKb?: number;
    productsCount: number;
    transactionsCount: number;
    categoriesCount: number;
    snapshotsCount?: number;
    dbPath?: string;
    databaseSizeKb?: number;
    isIntegrityOk?: boolean;
  };
  // Firebase Props
  user: User | null;
  fbLoading: boolean;
  fbCategories: Category[];
  fbProducts: Product[];
  fbTransactions: Transaction[];
  fbLogin: () => Promise<void>;
  fbLogout: () => Promise<void>;
  pushLocalToCloud: (categories: Category[], products: Product[], transactions: Transaction[]) => Promise<void>;
  selectedMonth?: number;
  setSelectedMonth?: React.Dispatch<React.SetStateAction<number>>;
  selectedYear?: number;
  setSelectedYear?: React.Dispatch<React.SetStateAction<number>>;
  filterMode?: 'monthly' | 'all';
  setFilterMode?: React.Dispatch<React.SetStateAction<'monthly' | 'all'>>;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  isAdmin = false,
  products,
  transactions,
  categories,
  addTransaction,
  updateProduct,
  setActiveTab,
  setSelectedProductForEdit,
  restoreDatabase,
  markAsSynced,
  snapshots = [],
  createManualSnapshot,
  restoreFromSnapshot,
  removeSnapshot,
  exportLocalBackup,
  exportEncryptedBackup,
  restoreEncryptedBackup,
  checkDbIntegrity,
  dbStats,
  user,
  fbLoading,
  fbCategories,
  fbProducts,
  fbTransactions,
  fbLogin,
  fbLogout,
  pushLocalToCloud,
  selectedMonth: propSelectedMonth,
  setSelectedMonth: propSetSelectedMonth,
  selectedYear: propSelectedYear,
  setSelectedYear: propSetSelectedYear,
  filterMode: propFilterMode,
  setFilterMode: propSetFilterMode
}) => {
  const canSell = true;

  // --- STATE FOR QUICK SALES TERMINAL ---
  const [activeCategoryKey, setActiveCategoryKey] = useState<string>(categories[0]?.key || '');

  // Sync activeCategoryKey when categories list loads or changes asynchronously
  useEffect(() => {
    if (categories && categories.length > 0) {
      const isCurrentKeyValid = categories.some(cat => cat.key === activeCategoryKey);
      if (!activeCategoryKey || !isCurrentKeyValid) {
        setActiveCategoryKey(categories[0].key);
      }
    }
  }, [categories, activeCategoryKey]);
  const [selectedBrand, setSelectedBrand] = useState<string>('');
  const [globalSearchQuery, setGlobalSearchQuery] = useState<string>('');
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [saleQty, setSaleQty] = useState<number>(1);
  const [salePriceInput, setSalePriceInput] = useState<string>('');
  const [saleNotes, setSaleNotes] = useState<string>('');
  const [saleSuccessMessage, setSaleSuccessMessage] = useState<string>('');
  
  // --- CLOUD SYNC LOGIC ---
  const isCloudDifferent = user && !fbLoading && (
    (fbProducts.length > 0 && fbProducts.length !== products.length) || 
    (fbCategories.length > 0 && fbCategories.length !== categories.length)
  );
  
  const cloudCount = fbProducts.length;
  const localCount = products.length;
  // --- STATE FOR CART / BASKET SYSTEM ---
  const [cart, setCart] = useState<{
    id: string;
    productId: string;
    productName: string;
    categoryKey: string;
    quantity: number;
    unitPrice: number;
    purchaseCost: number;
    warrantyMonths?: number;
    isRepair: boolean;
  }[]>([]);

  const [paymentMode, setPaymentMode] = useState<string>('Cash');
  const [sendWhatsApp, setSendWhatsApp] = useState<boolean>(false);
  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [customerName, setCustomerName] = useState<string>('');
  const [showReceiptModal, setShowReceiptModal] = useState<boolean>(false);
  const [receiptDetails, setReceiptDetails] = useState<{
    id: string;
    productName: string;
    quantity: number;
    unitPrice: number;
    totalPrice: number;
    paymentMode: string;
    customerName: string;
    customerPhone: string;
    date: string;
    items?: {
      productName: string;
      quantity: number;
      unitPrice: number;
      totalPrice: number;
      warrantyMonths?: number;
      warrantyExpiry?: string;
    }[];
    warrantyExpiry?: string;
    warrantyMonths?: number;
  } | null>(null);
  const [customReceiptText, setCustomReceiptText] = useState<string>('');
  const [repairWork, setRepairWork] = useState<string>('');

  const addToCart = () => {
    const salePrice = parseFloat(salePriceInput) || 0;
    if (isRepairingCategory) {
      if (!repairWork.trim()) {
        alert("⚠️ Please describe what repair work was done (काम का विवरण लिखें).");
        return;
      }
      if (salePrice <= 0) {
        alert("⚠️ Please enter a valid repairing charge (रिपेयरिंग चार्ज दर्ज करें).");
        return;
      }
      
      const cartItemId = `repair_${Date.now()}`;
      setCart((prev) => [
        ...prev,
        {
          id: cartItemId,
          productId: 'repair_service',
          productName: `Repairing: ${repairWork.trim()}`,
          categoryKey: activeCategoryKey,
          quantity: 1,
          unitPrice: salePrice,
          purchaseCost: 0,
          isRepair: true
        }
      ]);
      
      // Clear repair inputs
      setRepairWork('');
      setSalePriceInput('');
    } else {
      if (!selectedProduct) {
        alert("⚠️ Please select a product first.");
        return;
      }
      if (isBelowFloor) {
        alert(`⚠️ Securing safeguards error: Price cannot be below secure floor of ₹${priceFloor}`);
        return;
      }
      if (isOutOfStock) {
        alert(`⚠️ Stock deficit: Only ${selectedProduct.quantity} units are in stock`);
        return;
      }
      if (isInvalidQty) {
        alert("⚠️ Quantity must be greater than 0");
        return;
      }

      const existingIdx = cart.findIndex(item => item.productId === selectedProduct.id && item.unitPrice === salePrice);
      if (existingIdx !== -1) {
        const newCart = [...cart];
        const newQty = newCart[existingIdx].quantity + saleQty;
        if (newQty > selectedProduct.quantity) {
          alert(`⚠️ Stock deficit: Cannot add more than ${selectedProduct.quantity} units to cart.`);
          return;
        }
        newCart[existingIdx].quantity = newQty;
        setCart(newCart);
      } else {
        const cartItemId = `prod_${Date.now()}`;
        setCart((prev) => [
          ...prev,
          {
            id: cartItemId,
            productId: selectedProduct.id,
            productName: selectedProduct.name,
            categoryKey: activeCategoryKey,
            quantity: saleQty,
            unitPrice: salePrice,
            purchaseCost: selectedProduct.purchaseCost,
            warrantyMonths: selectedProduct.warrantyMonths,
            isRepair: false
          }
        ]);
      }

      // Reset product-specific selection inputs
      setSelectedProductId('');
      setSalePriceInput('');
      setSaleQty(1);
    }
  };

  const removeFromCart = (itemId: string) => {
    setCart((prev) => prev.filter(item => item.id !== itemId));
  };

  const clearCart = () => {
    setCart([]);
  };

  // --- WARRANTY CLAIM STATE ---
  const [isWarrantyTerminalOpen, setIsWarrantyTerminalOpen] = useState<boolean>(false);
  const [claimProductId, setClaimProductId] = useState<string>('');
  const [claimCustomerSearch, setClaimCustomerSearch] = useState<string>('');
  const [claimNotes, setClaimNotes] = useState<string>('Defective replacement');
  const [claimSuccessMessage, setClaimSuccessMessage] = useState<string>('');
  const [showClaimReceiptModal, setShowClaimReceiptModal] = useState<boolean>(false);
  const [claimReceiptText, setClaimReceiptText] = useState<string>('');
  const [claimReceiptDetails, setClaimReceiptDetails] = useState<{
    customerName: string;
    customerPhone: string;
    date: string;
    productName: string;
    reason: string;
    productId: string;
  } | null>(null);

  // --- MODAL SPECIFIC EDITABLE PHONE STATE & PRESETS ---
  const [modalPhone, setModalPhone] = useState<string>('');
  const [showAdvancedText, setShowAdvancedText] = useState<boolean>(false);

  useEffect(() => {
    if (receiptDetails) {
      setModalPhone(receiptDetails.customerPhone || '');
    }
  }, [receiptDetails]);

  useEffect(() => {
    if (claimReceiptDetails) {
      setModalPhone(claimReceiptDetails.customerPhone || '');
    }
  }, [claimReceiptDetails]);

  // --- MOBILE APK & BACKUP STATE & LOGIC ---
  const [isBackupPanelOpen, setIsBackupPanelOpen] = useState<boolean>(false);
  const [backupSuccessMessage, setBackupSuccessMessage] = useState<string>('');
  
  // --- MONTH/YEAR FILTER STATE FOR FINANCIALS ---
  const [internalMonth, setInternalMonth] = useState<number>(new Date().getMonth());
  const [internalYear, setInternalYear] = useState<number>(new Date().getFullYear());
  const [internalFilterMode, setInternalFilterMode] = useState<'monthly' | 'all'>('monthly');

  const selectedMonth = propSelectedMonth !== undefined ? propSelectedMonth : internalMonth;
  const setSelectedMonth = propSetSelectedMonth || setInternalMonth;
  const selectedYear = propSelectedYear !== undefined ? propSelectedYear : internalYear;
  const setSelectedYear = propSetSelectedYear || setInternalYear;
  const filterMode = propFilterMode !== undefined ? propFilterMode : internalFilterMode;
  const setFilterMode = propSetFilterMode || setInternalFilterMode;

  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
  ];

  const handlePrevMonth = () => {
    if (selectedMonth === 0) {
      setSelectedMonth(11);
      setSelectedYear(prev => prev - 1);
    } else {
      setSelectedMonth(prev => prev - 1);
    }
    setFilterMode('monthly');
  };

  const handleNextMonth = () => {
    if (selectedMonth === 11) {
      setSelectedMonth(0);
      setSelectedYear(prev => prev + 1);
    } else {
      setSelectedMonth(prev => prev + 1);
    }
    setFilterMode('monthly');
  };

  const handlePrevYear = () => {
    setSelectedYear(prev => prev - 1);
    setFilterMode('monthly');
  };

  const handleNextYear = () => {
    setSelectedYear(prev => prev + 1);
    setFilterMode('monthly');
  };

  const handleExportBackup = () => {
    try {
      const backupData = {
        app: "AccessoryPro",
        version: "2.4.1",
        timestamp: new Date().toISOString(),
        categories,
        products,
        transactions
      };
      const jsonString = `data:text/json;charset=utf-8,${encodeURIComponent(
        JSON.stringify(backupData, null, 2)
      )}`;
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute("href", jsonString);
      downloadAnchor.setAttribute("download", `Shivaji_Stock_Backup_${new Date().toISOString().slice(0,10)}.json`);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
      
      setBackupSuccessMessage("✅ Database JSON backup downloaded to phone!");
      setTimeout(() => setBackupSuccessMessage(''), 4000);
    } catch (err) {
      alert("❌ Backup export failed.");
    }
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const fileContent = event.target?.result as string;
        const backup = JSON.parse(fileContent);
        
        if (backup && (backup.products || backup.transactions || backup.categories)) {
          restoreDatabase(
            backup.categories || [],
            backup.products || [],
            backup.transactions || []
          );
          setBackupSuccessMessage("🎉 Database restored successfully from phone JSON backup!");
          setTimeout(() => setBackupSuccessMessage(''), 5000);
        } else {
          alert("❌ Invalid backup file format! (यह सही बैकअप फाइल नहीं है)");
        }
      } catch (err) {
        alert("❌ Failed to parse backup file! Check if the JSON is valid.");
      }
    };
    reader.readAsText(file);
  };

  // --- PREMIUM IMAGE COPY AND WHATSAPP REDIRECTS ---
  const [isCopyingImage, setIsCopyingImage] = useState<boolean>(false);
  const [copySuccessNotification, setCopySuccessNotification] = useState<string>('');

  const formatWhatsAppPhone = (phone: string): string => {
    const clean = phone.replace(/\D/g, '');
    if (!clean) return '';
    
    // If user typed 10 digits
    if (clean.length === 10) {
      return `91${clean}`;
    }
    // If user typed 11 digits starting with 0
    if (clean.length === 11 && clean.startsWith('0')) {
      return `91${clean.slice(1)}`;
    }
    // If user typed 12 digits starting with 91
    if (clean.length === 12 && clean.startsWith('91')) {
      return clean;
    }
    // If it is already longer than 10 digits and starts with 91, return as is
    if (clean.length > 10 && clean.startsWith('91')) {
      return clean;
    }
    // Fallback: if it's longer than 10 digits but doesn't start with 91 (e.g. international or typed without country prefix but with leading digits)
    return clean;
  };

  const handleCopyReceiptAndWhatsApp = async (elementId: string, phone: string, text: string = '') => {
    const element = document.getElementById(elementId);
    if (!element) {
      alert("Error: Receipt element not found in DOM");
      return;
    }

    // CRITICAL: Open WhatsApp synchronously IMMEDIATELY in response to the user's click gesture
    // This guarantees that browsers (Chrome, Safari, Firefox) will NEVER trigger the popup blocker!
    const formattedPhone = formatWhatsAppPhone(phone);
    const waUrl = formattedPhone 
      ? `https://api.whatsapp.com/send?phone=${formattedPhone}${text ? `&text=${encodeURIComponent(text)}` : ''}`
      : `https://api.whatsapp.com/send?${text ? `text=${encodeURIComponent(text)}` : ''}`;
    
    const waWindow = window.open(waUrl, '_blank');
    if (!waWindow) {
      console.warn("Popup blocked or failed to open synchronously. We will retry.");
    }

    setIsCopyingImage(true);
    setCopySuccessNotification('');

    try {
      // Small timeout to let any dynamic asset render completely
      await new Promise((resolve) => setTimeout(resolve, 300));

      // Render the receipt card HTML directly into a canvas
      const canvas = await html2canvas(element, {
        useCORS: true,
        backgroundColor: '#ffffff',
        scale: 3, // Ultra-high resolution for professional printing
        logging: false,
        onclone: (clonedDoc) => {
          // Force visibility of the capture area in the cloned document
          const clonedElement = clonedDoc.getElementById(elementId);
          if (clonedElement) {
            clonedElement.style.position = 'relative';
            clonedElement.style.left = '0';
            clonedElement.style.top = '0';
            clonedElement.style.transform = 'none';
            clonedElement.style.display = 'block';
            clonedElement.style.visibility = 'visible';
            clonedElement.style.background = '#ffffff';
          }
        }
      });

      canvas.toBlob(async (blob) => {
        if (!blob) {
          throw new Error("Could not generate image blob");
        }

        try {
          // Check if clipboard writing is supported
          if (navigator.clipboard && navigator.clipboard.write) {
            await navigator.clipboard.write([
              new ClipboardItem({
                [blob.type]: blob
              })
            ]);
            
            setCopySuccessNotification(
              `📋 फ़ोटो रसीद कॉपी हो गई है! व्हाट्सएप खुलने पर बस Paste (Ctrl+V) करें और सेंड दबाएं।`
            );
          } else {
            throw new Error("Clipboard API not available");
          }
        } catch (clipErr) {
          console.warn("Clipboard writing failed, falling back to instant download:", clipErr);
          
          // Browser fallback: instant direct PNG download
          const link = document.createElement('a');
          const timestamp = new Date().getTime();
          link.download = `Shivaji_Receipt_${timestamp}.png`;
          link.href = canvas.toDataURL('image/png');
          link.click();

          setCopySuccessNotification(
            `💾 रसीद इमेज डाउनलोड हो गई है! इसे व्हाट्सएप चैट में अटैच करके भेजें।`
          );
        } finally {
          setIsCopyingImage(false);
          // If the synchronous window failed to open, try opening it now
          if (!waWindow || waWindow.closed) {
             window.open(waUrl, '_blank');
          }
        }
      }, 'image/png');

    } catch (err) {
      console.error("Image rendering failed: ", err);
      setIsCopyingImage(false);
      alert("Image rendering failed. Try standard print/PDF option instead.");
    }
  };

  // --- WARRANTY CLAIMS HELPER LOGIC ---
  const warrantyProducts = useMemo(() => {
    return products.filter(p => p.warrantyMonths && p.warrantyMonths > 0);
  }, [products]);

  const matchedSales = useMemo(() => {
    if (!claimProductId) return [];
    return transactions.filter(tx => {
      // Find sales of the selected product
      if (tx.type !== 'sale' || tx.productId !== claimProductId) return false;
      
      const searchLower = claimCustomerSearch.trim().toLowerCase();
      if (!searchLower) return true; // Show all recent orders if search is empty
      
      const nameMatch = tx.customerName?.toLowerCase().includes(searchLower);
      const phoneMatch = tx.customerPhone?.includes(searchLower);
      const txIdMatch = tx.id?.toLowerCase().includes(searchLower);
      
      return nameMatch || phoneMatch || txIdMatch;
    });
  }, [transactions, claimProductId, claimCustomerSearch]);

  const handleProcessWarrantyClaim = (selectedTx: Transaction | null, customerNameVal: string = '', customerPhoneVal: string = '') => {
    if (!claimProductId) {
      alert("⚠️ Select product to replace first.");
      return;
    }
    const targetProduct = products.find(p => p.id === claimProductId);
    if (!targetProduct) return;

    if (targetProduct.quantity <= 0) {
      alert(`⚠️ Stock Deficit Alert: Active stock is empty (0 units) for "${targetProduct.name}". Cannot issue replacement until inventory is refilled.`);
      return;
    }

    const finalName = customerNameVal.trim() || selectedTx?.customerName || 'Valued Customer';
    const finalPhone = customerPhoneVal.trim() || selectedTx?.customerPhone || '';

    // Create the warranty claim transaction
    addTransaction({
      type: 'warranty_claim',
      productId: claimProductId,
      productName: targetProduct.name,
      categoryKey: targetProduct.categoryKey,
      quantity: 1,
      unitPrice: 0, // Free swap replacement
      notes: `🛡️ Warranty Replacement: Replaced defective piece. Reason: ${claimNotes.trim()}. ${selectedTx ? `Original Order ID: ${selectedTx.id}` : 'Direct swap (Direct change)'}`,
      customerName: finalName,
      customerPhone: finalPhone || undefined
    });

    const todayDate = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

    // Generate custom WhatsApp Receipt text for claim replacement
    const replacementReceiptText = `*SHIVAJI TECH SOLUTIONS* 🛡️🔄
----------------------------------------
*Warranty Replacement Receipt*
----------------------------------------
👤 *Customer Name:* ${finalName}
📱 *Mobile Number:* ${finalPhone || 'N/A'}
📅 *Date of Swap:* ${todayDate}

*Product Swapped / Replaced:*
📦 *Product Name:* ${targetProduct.name}
🔧 *Reason for Fault:* ${claimNotes.trim()}
💰 *Charges:* ₹0 (FREE UNDER WARRANTY)

----------------------------------------
*Status:* ✅ WARRANTY REPLACEMENT SUCCESSFUL
📢 *Note:* Your original purchase warranty remains valid!
----------------------------------------
Thank you for trusting Shivaji Tech Solutions! 🙏
_Visit again soon!_`;

    setClaimReceiptDetails({
      customerName: finalName,
      customerPhone: finalPhone,
      date: todayDate,
      productName: targetProduct.name,
      reason: claimNotes.trim(),
      productId: claimProductId
    });
    setClaimReceiptText(replacementReceiptText);
    setClaimSuccessMessage(`Successfully swapped 1 defective "${targetProduct.name}"! Active inventory reduced.`);
    setShowClaimReceiptModal(true);

    // Reset claim terminal form state
    setClaimProductId('');
    setClaimCustomerSearch('');
    setClaimNotes('Defective replacement');
    
    // Clear status message after 4 seconds
    setTimeout(() => {
      setClaimSuccessMessage('');
    }, 4000);
  };

  // --- PREMIUM INVOICE PRINT HANDLERS ---
  const handlePrintSaleReceipt = (details: any) => {
    const upiId = 'shivajimobile@okaxis';
    const totalPrice = details.totalPrice;
    const subtotal = Math.round(totalPrice / 1.18);
    const gstAmount = totalPrice - subtotal;
    const upiUrl = `upi://pay?pa=${upiId}&pn=Shivaji%20Mobile%20%26%20Tech%20Solutions&am=${totalPrice}&cu=INR`;
    const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(upiUrl)}`;

    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert("⚠️ Please allow popups to print the receipt.");
      return;
    }

    const itemsHtml = details.items && details.items.length > 0
      ? details.items.map((item: any) => `
        <tr>
          <td>
            <div style="font-weight: bold; color: #111827;">${escapeHtml(item.productName)}</div>
            ${item.warrantyExpiry ? `<div style="font-size: 10px; color: #059669; margin-top: 2px;">🛡️ Warranty till: ${escapeHtml(item.warrantyExpiry)} (${escapeHtml(item.warrantyMonths)} Months)</div>` : ''}
          </td>
          <td style="text-align: center;">${escapeHtml(item.quantity)}</td>
          <td style="text-align: right;">₹${escapeHtml(item.unitPrice)}</td>
          <td style="text-align: right;">₹${escapeHtml(item.totalPrice)}</td>
        </tr>
      `).join('')
      : `
        <tr>
          <td>${escapeHtml(details.productName)}</td>
          <td style="text-align: center;">${escapeHtml(details.quantity)}</td>
          <td style="text-align: right;">₹${escapeHtml(details.unitPrice)}</td>
          <td style="text-align: right;">₹${escapeHtml(details.totalPrice)}</td>
        </tr>
      `;

    let warrantyBlock = '';
    if (details.items && details.items.length > 0) {
      const warrantedItems = details.items.filter((i: any) => i.warrantyExpiry);
      if (warrantedItems.length > 0) {
        warrantyBlock = `<strong>🛡️ Warranty Coverage:</strong><br>` + warrantedItems.map((i: any) => 
          `• <strong>${escapeHtml(i.productName)}</strong> is covered under store warranty of <strong>${escapeHtml(i.warrantyMonths)} Months</strong>, valid till <strong>${escapeHtml(i.warrantyExpiry)}</strong>.`
        ).join('<br>');
      } else {
        warrantyBlock = 'No standard warranty is applicable for these products/services unless specified.';
      }
    } else {
      warrantyBlock = details.warrantyExpiry 
        ? `This product is covered under a valid store warranty of <strong>${escapeHtml(details.warrantyMonths)} Months</strong>, valid till <strong>${escapeHtml(details.warrantyExpiry)}</strong>.`
        : 'No standard warranty is applicable for this service/product unless specified.';
    }

    printWindow.document.write(`
      <html>
        <head>
          <title>Invoice - Shivaji Mobile</title>
          <style>
            * { box-sizing: border-box; margin: 0; padding: 0; }
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #1F2937; padding: 25px; background: #fff; }
            .receipt-container { width: 100%; max-width: 600px; margin: 0 auto; border: 1px solid #E5E7EB; padding: 30px; border-radius: 8px; position: relative; }
            .receipt-container::before { content: ""; position: absolute; top: 0; left: 0; width: 100%; height: 6px; background-color: #0B468C; border-top-left-radius: 8px; border-top-right-radius: 8px; }
            .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #F3F4F6; padding-bottom: 15px; margin-bottom: 20px; }
            .brand-title { font-size: 18px; font-weight: 800; color: #0B468C; text-transform: uppercase; line-height: 1.2; margin-bottom: 3px; }
            .brand-desc { font-size: 10px; color: #4B5563; }
            .meta { text-align: right; font-size: 11px; color: #6B7280; }
            .badge { background-color: #EBF5FF; color: #0B468C; font-weight: 700; padding: 3px 8px; border-radius: 4px; font-size: 9px; display: inline-block; margin-bottom: 5px; }
            .customer { display: flex; justify-content: space-between; background-color: #F9FAFB; padding: 12px; border-radius: 6px; margin-bottom: 20px; border: 1px solid #E5E7EB; font-size: 11px; }
            .customer-title { font-size: 9px; text-transform: uppercase; color: #6B7280; font-weight: 700; margin-bottom: 3px; }
            .customer-name { font-weight: 700; color: #111827; }
            .table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 12px; }
            .table th { background-color: #0B468C; color: #FFFFFF; font-size: 10px; font-weight: 600; text-transform: uppercase; padding: 8px 10px; text-align: left; }
            .table th:last-child { text-align: right; }
            .table td { padding: 10px; border-bottom: 1px solid #E5E7EB; }
            .table td:last-child { text-align: right; font-weight: 600; }
            .summary { display: flex; justify-content: flex-end; margin-bottom: 20px; font-size: 12px; }
            .summary-table { width: 220px; }
            .summary-row { display: flex; justify-content: space-between; padding: 4px 0; color: #4B5563; }
            .summary-row.total { border-top: 2px solid #E5E7EB; padding-top: 8px; font-weight: 800; color: #0B468C; font-size: 14px; }
            .policy { background-color: #F9FAFB; border-left: 3px solid #0B468C; padding: 10px; margin-bottom: 20px; font-size: 10.5px; color: #4B5563; border-radius: 0 4px 4px 0; }
            .upi { text-align: center; border-top: 1px dashed #E5E7EB; padding-top: 15px; margin-bottom: 15px; }
            .upi-title { font-size: 10px; font-weight: 700; color: #0B468C; margin-bottom: 8px; text-transform: uppercase; }
            .qr { width: 110px; height: 110px; margin: 0 auto 5px; display: block; }
            .footer { text-align: center; font-size: 10px; color: #6B7280; border-top: 1px solid #F3F4F6; padding-top: 15px; }
            @media print {
              body { padding: 0; margin: 0; background: #fff; }
              .receipt-container { border: none; max-width: 100%; padding: 0; }
              .receipt-container::before { display: none; }
            }
          </style>
        </head>
        <body>
          <div class="receipt-container">
            <div class="header">
              <div>
                <h1 class="brand-title">Shivaji Mobile &<br>Shivaji Tech Solutions</h1>
                <p class="brand-desc">Mobile Sales, Repairing, Accessories & Tech Services</p>
              </div>
              <div class="meta">
                <span class="badge">PAID RECEIPT</span>
                <div>Order ID: <strong>${escapeHtml(details.id)}</strong></div>
                <div>Date: <strong>${escapeHtml(details.date)}</strong></div>
                <div>Payment: <strong>${escapeHtml(details.paymentMode)}</strong></div>
              </div>
            </div>

            <div class="customer">
              <div>
                <div class="customer-title">Customer / Client</div>
                <div class="customer-name">${escapeHtml(details.customerName)}</div>
                <div>Phone: ${escapeHtml(details.customerPhone || 'Walk-in')}</div>
              </div>
              <div style="text-align: right;">
                <div class="customer-title">Billed By</div>
                <div class="customer-name" style="color: #0B468C;">Shivaji POS</div>
                <div>GSTIN: 27SHIVAJI9999P1ZX</div>
              </div>
            </div>

            <table class="table">
              <thead>
                <tr>
                  <th>Item / Service Description</th>
                  <th style="text-align: center; width: 50px;">Qty</th>
                  <th style="text-align: right; width: 90px;">Rate (Rs)</th>
                  <th style="text-align: right; width: 100px;">Amount (Rs)</th>
                </tr>
              </thead>
              <tbody>
                ${itemsHtml}
              </tbody>
            </table>

            <div class="summary">
              <div class="summary-table">
                <div class="summary-row">
                  <span>Subtotal</span>
                  <span>₹${escapeHtml(subtotal)}</span>
                </div>
                <div class="summary-row">
                  <span>GST (18% Included)</span>
                  <span>₹${escapeHtml(gstAmount)}</span>
                </div>
                <div class="summary-row total">
                  <span>Grand Total</span>
                  <span>₹${escapeHtml(totalPrice)}</span>
                </div>
              </div>
            </div>

            <div class="policy">
              ${warrantyBlock}
            </div>

            <div class="upi">
              <div class="upi-title">⚡ SCAN TO PAY (UPI Instant Transfer) ⚡</div>
              <img class="qr" src="${escapeHtml(qrCodeUrl)}" alt="UPI QR">
              <div style="font-size: 10px; color: #4B5563; margin-top: 4px;">
                UPI ID: <strong style="font-family: monospace; color: #111827;">${escapeHtml(upiId)}</strong>
              </div>
            </div>

            <div class="footer">
              <p style="font-weight: bold; color: #1F2937; margin-bottom: 5px;">🙏 Thank you for trusting Shivaji Mobile! 🙏</p>
              <p>Opposite Railway Station, Main Bazaar, Shivaji Chowk</p>
              <p>Phone: +91 98765 43210 | Email: support@shivajimobile.com</p>
            </div>
          </div>
          <script>
            window.onload = function() {
              window.print();
              setTimeout(function() { window.close(); }, 500);
            };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  const handlePrintClaimReceipt = (details: any) => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert("⚠️ Please allow popups to print the receipt.");
      return;
    }

    printWindow.document.write(`
      <html>
        <head>
          <title>Warranty Replacement Receipt - Shivaji Mobile</title>
          <style>
            * { box-sizing: border-box; margin: 0; padding: 0; }
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #1F2937; padding: 25px; background: #fff; }
            .receipt-container { width: 100%; max-width: 600px; margin: 0 auto; border: 1px solid #E5E7EB; padding: 30px; border-radius: 8px; position: relative; }
            .receipt-container::before { content: ""; position: absolute; top: 0; left: 0; width: 100%; height: 6px; background-color: #0B468C; border-top-left-radius: 8px; border-top-right-radius: 8px; }
            .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #F3F4F6; padding-bottom: 15px; margin-bottom: 20px; }
            .brand-title { font-size: 18px; font-weight: 800; color: #0B468C; text-transform: uppercase; line-height: 1.2; margin-bottom: 3px; }
            .brand-desc { font-size: 10px; color: #4B5563; }
            .meta { text-align: right; font-size: 11px; color: #6B7280; }
            .badge { background-color: #FEF3C7; color: #D97706; font-weight: 700; padding: 3px 8px; border-radius: 4px; font-size: 9px; display: inline-block; margin-bottom: 5px; }
            .customer { display: flex; justify-content: space-between; background-color: #F9FAFB; padding: 12px; border-radius: 6px; margin-bottom: 20px; border: 1px solid #E5E7EB; font-size: 11px; }
            .customer-title { font-size: 9px; text-transform: uppercase; color: #6B7280; font-weight: 700; margin-bottom: 3px; }
            .customer-name { font-weight: 700; color: #111827; }
            .table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 12px; }
            .table th { background-color: #0B468C; color: #FFFFFF; font-size: 10px; font-weight: 600; text-transform: uppercase; padding: 8px 10px; text-align: left; }
            .table th:last-child { text-align: right; }
            .table td { padding: 10px; border-bottom: 1px solid #E5E7EB; }
            .table td:last-child { text-align: right; font-weight: 600; color: #059669; }
            .policy { background-color: #ECFDF5; border-left: 3px solid #10B981; padding: 12px; margin-bottom: 20px; font-size: 11px; color: #065F46; border-radius: 0 4px 4px 0; }
            .footer { text-align: center; font-size: 10px; color: #6B7280; border-top: 1px solid #F3F4F6; padding-top: 15px; }
            @media print {
              body { padding: 0; margin: 0; background: #fff; }
              .receipt-container { border: none; max-width: 100%; padding: 0; }
              .receipt-container::before { display: none; }
            }
          </style>
        </head>
        <body>
          <div class="receipt-container">
            <div class="header">
              <div>
                <h1 class="brand-title">Shivaji Mobile &<br>Shivaji Tech Solutions</h1>
                <p class="brand-desc">Mobile Sales, Repairing, Accessories & Tech Services</p>
              </div>
              <div class="meta">
                <span class="badge">WARRANTY EXCHANGE</span>
                <div>Date: <strong>${escapeHtml(details.date)}</strong></div>
              </div>
            </div>

            <div class="customer">
              <div>
                <div class="customer-title">Customer Details</div>
                <div class="customer-name">${escapeHtml(details.customerName)}</div>
                <div>Phone: ${escapeHtml(details.customerPhone || 'N/A')}</div>
              </div>
              <div style="text-align: right;">
                <div class="customer-title">Billed By</div>
                <div class="customer-name" style="color: #0B468C;">Shivaji POS</div>
                <div>GSTIN: 27SHIVAJI9999P1ZX</div>
              </div>
            </div>

            <table class="table">
              <thead>
                <tr>
                  <th>Product Swapped / Replaced</th>
                  <th style="text-align: center; width: 50px;">Qty</th>
                  <th style="text-align: right; width: 120px;">Swap Fees</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <div style="font-weight: bold; color: #111827;">${escapeHtml(details.productName)}</div>
                    <div style="font-size: 10px; color: #6B7280; margin-top: 2px;">Reason: ${escapeHtml(details.reason)}</div>
                  </td>
                  <td style="text-align: center;">1 unit</td>
                  <td style="text-align: right;">₹0 (FREE SWAP)</td>
                </tr>
              </tbody>
            </table>

            <div class="policy">
              <strong>🛡️ Status: WARRANTY REPLACEMENT SUCCESSFUL</strong><br>
              This swap is processed completely free of charge under Shivaji Mobile's active warranty coverage. Your original purchase warranty benefits remain fully applicable.
            </div>

            <div class="footer">
              <p style="font-weight: bold; color: #1F2937; margin-bottom: 5px;">🙏 Thank you for trusting Shivaji Mobile! 🙏</p>
              <p>Opposite Railway Station, Main Bazaar, Shivaji Chowk</p>
              <p>Phone: +91 98765 43210 | Email: support@shivajimobile.com</p>
            </div>
          </div>
          <script>
            window.onload = function() {
              window.print();
              setTimeout(function() { window.close(); }, 500);
            };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  // Check if current active category is a Repairing category
  const isRepairingCategory = useMemo(() => {
    if (!activeCategoryKey) return false;
    const cat = categories.find(c => c.key === activeCategoryKey);
    return cat ? cat.name.toLowerCase().includes('repair') : false;
  }, [activeCategoryKey, categories]);

  // Get products of active category or global search
  const terminalProducts = useMemo(() => {
    if (globalSearchQuery.trim()) {
      const query = globalSearchQuery.toLowerCase().trim();
      return products.map(p => {
        const isPrimaryMatch = p.name.toLowerCase().includes(query) || 
                              p.primaryModel?.toLowerCase().includes(query) ||
                              p.sku.toLowerCase().includes(query);
        
        const compatibilityMatch = p.compatibility?.find(c => c.toLowerCase().includes(query));
        
        return {
          ...p,
          isPrimaryMatch,
          isCompatibilityMatch: !isPrimaryMatch && !!compatibilityMatch,
          matchedModel: compatibilityMatch
        };
      }).filter(p => p.isPrimaryMatch || p.isCompatibilityMatch);
    }

    let filtered = products.filter(p => p.categoryKey === activeCategoryKey);
    
    if (activeCategoryKey === 'folder' && selectedBrand) {
      filtered = filtered.filter(p => p.brand === selectedBrand);
    }

    return filtered.map(p => ({ ...p, isPrimaryMatch: true, isCompatibilityMatch: false }));
  }, [products, activeCategoryKey, globalSearchQuery, selectedBrand]);

  // Find currently selected product in terminal
  const selectedProduct = useMemo(() => {
    const p = products.find(p => p.id === selectedProductId);
    if (!p) return null;
    
    // Enrich with search context if needed
    const query = globalSearchQuery.toLowerCase().trim();
    if (query) {
      const isPrimaryMatch = p.name.toLowerCase().includes(query) || 
                            p.primaryModel?.toLowerCase().includes(query) ||
                            p.sku.toLowerCase().includes(query);
      const compatibilityMatch = p.compatibility?.find(c => c.toLowerCase().includes(query));
      return {
        ...p,
        isPrimaryMatch,
        isCompatibilityMatch: !isPrimaryMatch && !!compatibilityMatch,
        matchedModel: compatibilityMatch
      };
    }
    return { ...p, isPrimaryMatch: true, isCompatibilityMatch: false };
  }, [products, selectedProductId, globalSearchQuery]);

  // Autofill recommended price when product changes
  React.useEffect(() => {
    if (selectedProduct) {
      setSalePriceInput(selectedProduct.recommendedSellPrice.toString());
      setSaleQty(1);
    } else {
      setSalePriceInput('');
      setSaleQty(1);
    }
  }, [selectedProduct]);

  // --- FINANCIAL CALCULATIONS ---
  // Indian currency formatting helper
  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0
    }).format(val);
  };

  // Filtered transactions based on month/year selection
  const filteredTransactionsForStats = useMemo(() => {
    if (filterMode === 'all') return transactions;
    
    return transactions.filter(t => {
      const d = new Date(t.date);
      return d.getMonth() === selectedMonth && d.getFullYear() === selectedYear;
    });
  }, [transactions, selectedMonth, selectedYear, filterMode]);

  const stats = useMemo(() => {
    // 1. Revenue = Quantity Sold * Actual Sale Price
    const revenue = filteredTransactionsForStats
      .filter(t => t.type === 'sale')
      .reduce((sum, t) => sum + (t.quantity * t.unitPrice), 0);

    // 2. Net Profit = (Actual Sale Price - Unit Purchase Cost) * Quantity Sold
    const netProfit = filteredTransactionsForStats
      .filter(t => t.type === 'sale')
      .reduce((sum, t) => {
        // Find product to get its unit purchase cost
        const prod = products.find(p => p.id === t.productId);
        // Fallback purchase cost: if product is deleted, look for procurement transactions,
        // otherwise assume a default cost factor of 65% of sale price.
        // For repairing services, purchase cost is 0 (pure service revenue)
        let purchaseCost = prod ? prod.purchaseCost : 0;
        if (!prod) {
          const isRepair = t.productId === 'repair_service' || 
                           t.productId === 'repairing_frp_service' ||
                           t.categoryKey?.toLowerCase().includes('repair') ||
                           categories.find(c => c.key === t.categoryKey)?.name.toLowerCase().includes('repair');
          if (isRepair) {
            purchaseCost = 0;
          } else {
            const procs = transactions.filter(pt => pt.type === 'procurement' && pt.productId === t.productId);
            if (procs.length > 0) {
              purchaseCost = procs[0].unitPrice;
            } else {
              purchaseCost = t.unitPrice * 0.65;
            }
          }
        }
        return sum + ((t.unitPrice - purchaseCost) * t.quantity);
      }, 0);

    // 3. Stock Valuation = Remaining Quantity * Unit Purchase Cost
    const valuation = products.reduce((sum, p) => sum + (p.quantity * p.purchaseCost), 0);

    // 4. Low stock count (threshold < 5)
    const lowStockItems = products.filter(p => p.quantity < 5);

    // Total products & Categories
    const totalInventoryCount = products.reduce((sum, p) => sum + p.quantity, 0);

    return {
      revenue,
      netProfit,
      valuation,
      lowStockCount: lowStockItems.length,
      lowStockItems,
      totalInventoryCount,
      profitMargin: revenue > 0 ? (netProfit / revenue) * 100 : 0
    };
  }, [products, filteredTransactionsForStats, categories, transactions]);

  // --- FLOORS SAFEGUARD CHECKS ---
  const priceFloor = useMemo(() => {
    if (!selectedProduct) return 0;
    // Floor Safeguard: If minSellPrice is set, use it. Else fallback to unit purchaseCost.
    return selectedProduct.minSellPrice !== null && selectedProduct.minSellPrice !== undefined
      ? selectedProduct.minSellPrice
      : selectedProduct.purchaseCost;
  }, [selectedProduct]);

  const salePrice = parseFloat(salePriceInput) || 0;
  const isBelowFloor = selectedProduct ? (salePrice < priceFloor) : false;
  const isOutOfStock = selectedProduct ? (selectedProduct.quantity < saleQty) : false;
  const isInvalidQty = saleQty <= 0;

  // Real-time terminal draft calculations
  const terminalDraft = useMemo(() => {
    if (!selectedProduct) return { revenue: 0, profit: 0, margin: 0 };
    const rev = saleQty * salePrice;
    const profit = (salePrice - selectedProduct.purchaseCost) * saleQty;
    const margin = rev > 0 ? (profit / rev) * 100 : 0;
    return { revenue: rev, profit, margin };
  }, [selectedProduct, saleQty, salePrice]);

  // Handle sales checkout (Multi-Item Cart version)
  const handleProcessSale = (e: React.FormEvent) => {
    e.preventDefault();
    
    if (cart.length === 0) {
      alert("⚠️ Your cart is empty. Please add items to the bill first!");
      return;
    }

    // Check if WhatsApp option is enabled and phone is provided
    if (sendWhatsApp && !customerPhone.trim()) {
      alert("⚠️ Please enter a customer mobile number to send the WhatsApp receipt.");
      return;
    }

    const generatedId = `TX-${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
    const todayDate = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

    // Process transactions sequentially
    cart.forEach((item) => {
      const warrantyExpiryDate = (!item.isRepair && item.warrantyMonths) 
        ? (() => {
            const d = new Date();
            d.setMonth(d.getMonth() + item.warrantyMonths);
            return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
          })()
        : undefined;

      addTransaction({
        type: 'sale',
        productId: item.productId,
        productName: item.productName,
        categoryKey: item.categoryKey,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        notes: item.isRepair 
          ? `${item.productName} (${paymentMode})` 
          : (saleNotes || `POS Terminal Sale via ${paymentMode}`),
        paymentMode: paymentMode,
        customerPhone: sendWhatsApp ? customerPhone : undefined,
        customerName: customerName || undefined,
        warrantyExpiry: warrantyExpiryDate
      });
    });

    const receiptItems = cart.map((item) => {
      const warrantyExpiryDate = (!item.isRepair && item.warrantyMonths) 
        ? (() => {
            const d = new Date();
            d.setMonth(d.getMonth() + item.warrantyMonths);
            return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
          })()
        : undefined;

      return {
        productName: item.productName,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        totalPrice: item.quantity * item.unitPrice,
        warrantyMonths: item.warrantyMonths,
        warrantyExpiry: warrantyExpiryDate
      };
    });

    const grandTotal = receiptItems.reduce((sum, item) => sum + item.totalPrice, 0);

    const receipt = {
      id: generatedId,
      productName: receiptItems.map(i => `${i.productName} (${i.quantity}x)`).join(', '),
      quantity: 1,
      unitPrice: grandTotal,
      totalPrice: grandTotal,
      paymentMode: paymentMode,
      customerName: customerName.trim() || 'Valued Customer',
      customerPhone: customerPhone.trim(),
      date: todayDate,
      items: receiptItems
    };

    setReceiptDetails(receipt);

    // Multi-item dynamic template
    let defaultText = `*SHIVAJI TECH SOLUTIONS* 📱🧾\n`;
    defaultText += `----------------------------------------\n`;
    defaultText += `*Invoice / Digital Receipt*\n`;
    defaultText += `----------------------------------------\n`;
    defaultText += `👤 *Customer:* ${receipt.customerName}\n`;
    defaultText += `📅 *Date:* ${receipt.date}\n\n`;
    defaultText += `*Items Sold:*\n`;
    
    receiptItems.forEach((item, index) => {
      defaultText += `${index + 1}. *${item.productName}*\n`;
      defaultText += `   🔢 *Qty:* ${item.quantity} unit(s)\n`;
      defaultText += `   💰 *Rate:* ₹${item.unitPrice} | *Total:* ₹${item.totalPrice}\n`;
      if (item.warrantyExpiry) {
        defaultText += `   🛡️ *Warranty:* ${item.warrantyMonths} Months (Till ${item.warrantyExpiry})\n`;
      }
      defaultText += `\n`;
    });

    defaultText += `----------------------------------------\n`;
    defaultText += `💵 *Grand Total:* ₹${grandTotal}\n`;
    defaultText += `💳 *Payment Mode:* ${paymentMode}\n`;
    if (saleNotes.trim()) {
      defaultText += `📝 *Notes:* ${saleNotes.trim()}\n`;
    }
    defaultText += `----------------------------------------\n`;
    defaultText += `*Status:* ✅ SUCCESS / PAID\n\n`;
    defaultText += `Thank you for your business! 🙏\n`;
    defaultText += `For any support, contact Shivaji Tech Solutions.\n`;
    defaultText += `_Visit again soon!_`;

    setCustomReceiptText(defaultText);

    if (sendWhatsApp) {
      setShowReceiptModal(true);
    } else {
      setSaleSuccessMessage(`Successfully completed sale of ${cart.length} items for ₹${grandTotal}!`);
      // Auto-clear message after 4 seconds
      setTimeout(() => {
        setSaleSuccessMessage('');
      }, 4000);
    }

    // Clear selections & cart
    setCart([]);
    setActiveCategoryKey('');
    setSelectedProductId('');
    setSaleQty(1);
    setSalePriceInput('');
    setSaleNotes('');
    setRepairWork('');
    setPaymentMode('Cash');
    setSendWhatsApp(false);
    setCustomerPhone('');
    setCustomerName('');
  };

  // --- INTERACTIVE CHART DATA (LAST 7 DAYS) ---
  const chartData = useMemo(() => {
    const days = [];
    const now = new Date();
    
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(now.getDate() - i);
      const dateString = d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' });
      const rawDate = d.toDateString();
      
      // Calculate daily sales revenue
      const dailySales = transactions
        .filter(t => t.type === 'sale' && new Date(t.date).toDateString() === rawDate)
        .reduce((sum, t) => sum + (t.quantity * t.unitPrice), 0);
        
      days.push({ name: dateString, amount: dailySales });
    }
    return days;
  }, [transactions]);

  const maxAmount = Math.max(...chartData.map(d => d.amount), 1000);

  return (
    <div className="space-y-2.5">
      {/* SUCCESS BANNER */}
      {saleSuccessMessage && (
        <div className="bg-[#10B981]/15 border border-[#10B981] text-[#2DD4BF] p-3.5 rounded-xl flex items-center gap-3 animate-pulse">
          <CheckCircle2 className="text-[#2DD4BF] flex-shrink-0" size={20} />
          <p className="text-sm font-medium">{saleSuccessMessage}</p>
        </div>
      )}


      {/* OPERATIONAL HIGH-LEVEL STATISTICS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {/* REVENUE */}
        <div className="bg-gradient-to-br from-[#171A24] to-[#11131a] border border-[#202533] p-3 rounded-xl relative overflow-hidden flex flex-col justify-between min-h-[85px] sm:min-h-[90px] shadow-md hover:border-[#3b435b] transition-all duration-300">
          <div className="absolute top-0 right-0 w-8 h-8 bg-[#5B8DEF]/10 rounded-bl-full flex items-center justify-center pointer-events-none">
            <TrendingUp className="text-[#5B8DEF]" size={11} />
          </div>
          <div>
            <p className="text-[9px] font-mono text-gray-500 uppercase tracking-wider font-semibold">Revenue</p>
            <h3 className="text-sm sm:text-base lg:text-lg font-display font-bold text-white mt-1 leading-none tracking-tight">
              {formatCurrency(stats.revenue)}
            </h3>
          </div>
          <span className="mt-1.5 self-start inline-flex items-center gap-1 text-[8px] text-[#2DD4BF] bg-[#2DD4BF]/10 px-2 py-0.5 rounded-full font-mono leading-none border border-emerald-500/15">
            <span className="w-1 h-1 rounded-full bg-[#2DD4BF] animate-ping"></span>
            POS Active
          </span>
        </div>

        {/* NET PROFIT */}
        <div className="bg-gradient-to-br from-[#171A24] to-[#11131a] border border-[#202533] p-3 rounded-xl relative overflow-hidden flex flex-col justify-between min-h-[85px] sm:min-h-[90px] shadow-md hover:border-[#3b435b] transition-all duration-300">
          <div className="absolute top-0 right-0 w-8 h-8 bg-[#2DD4BF]/10 rounded-bl-full flex items-center justify-center pointer-events-none">
            <IndianRupee className="text-[#2DD4BF]" size={11} />
          </div>
          <div>
            <p className="text-[9px] font-mono text-gray-500 uppercase tracking-wider font-semibold">Net Profit</p>
            <h3 className="text-sm sm:text-base lg:text-lg font-display font-bold text-[#2DD4BF] mt-1 leading-none tracking-tight">
              {formatCurrency(stats.netProfit)}
            </h3>
          </div>
          <span className="mt-1.5 self-start inline-flex items-center gap-1 text-[8px] text-gray-400 bg-[#1F2433] px-2 py-0.5 rounded-full font-mono leading-none border border-white/5">
            Margin: {stats.profitMargin.toFixed(0)}%
          </span>
        </div>

        {/* STOCK VALUATION */}
        <div className="bg-gradient-to-br from-[#171A24] to-[#11131a] border border-[#202533] p-3 rounded-xl relative overflow-hidden flex flex-col justify-between min-h-[85px] sm:min-h-[90px] shadow-md hover:border-[#3b435b] transition-all duration-300">
          <div className="absolute top-0 right-0 w-8 h-8 bg-purple-500/10 rounded-bl-full flex items-center justify-center pointer-events-none">
            <Package className="text-purple-400" size={11} />
          </div>
          <div>
            <p className="text-[9px] font-mono text-gray-500 uppercase tracking-wider font-semibold">Valuation</p>
            <h3 className="text-sm sm:text-base lg:text-lg font-display font-bold text-white mt-1 leading-none tracking-tight">
              {formatCurrency(stats.valuation)}
            </h3>
          </div>
          <span className="mt-1.5 self-start inline-flex items-center gap-1 text-[8px] text-purple-300 bg-purple-500/10 px-2 py-0.5 rounded-full font-mono leading-none border border-purple-500/10">
            {stats.totalInventoryCount} items
          </span>
        </div>

        {/* DEFICIT LEVEL ALERT */}
        <div className={`bg-gradient-to-br from-[#171A24] to-[#11131a] border p-3 rounded-xl relative overflow-hidden flex flex-col justify-between min-h-[85px] sm:min-h-[90px] shadow-md transition-all duration-300 ${stats.lowStockCount > 0 ? 'border-amber-500/30 hover:border-amber-500/50' : 'border-[#202533] hover:border-[#3b435b]'}`}>
          <div className="absolute top-0 right-0 w-8 h-8 bg-amber-500/10 rounded-bl-full flex items-center justify-center pointer-events-none">
            <AlertTriangle className={`text-amber-400 ${stats.lowStockCount > 0 && 'animate-bounce'}`} size={11} />
          </div>
          <div>
            <p className="text-[9px] font-mono text-gray-500 uppercase tracking-wider font-semibold">Deficits</p>
            <h3 className={`text-sm sm:text-base lg:text-lg font-display font-bold mt-1 leading-none tracking-tight ${stats.lowStockCount > 0 ? 'text-amber-400' : 'text-white'}`}>
              {stats.lowStockCount} Items
            </h3>
          </div>
          {stats.lowStockCount > 0 ? (
            <span className="mt-1.5 self-start inline-flex items-center gap-1 text-[8px] text-amber-300 bg-amber-500/15 px-2 py-0.5 rounded-full font-mono animate-pulse leading-none border border-amber-500/20">
              ⚠️ Critical Restock
            </span>
          ) : (
            <span className="mt-1.5 self-start inline-flex items-center gap-1 text-[8px] text-[#2DD4BF] bg-emerald-500/10 px-2 py-0.5 rounded-full font-mono leading-none border border-emerald-500/10">
              Healthy Stock
            </span>
          )}
        </div>
      </div>

      {/* MAIN TWO-COLUMN RESPONSIVE LAYOUT */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start mt-4">
        {/* LEFT COLUMN: OPERATIONS, TRACKERS, AND BACKUPS */}
        <div className="lg:col-span-5 xl:col-span-5 space-y-4">

          {/* REAL-TIME METRICS & TELEMETRY GRAPH */}
          <div className="bg-[#171A24] border border-[#202533] p-3 rounded-xl shadow-lg flex flex-col justify-between">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-mono text-[#5B8DEF] font-semibold tracking-wider uppercase">Sales Telemetry (Past 7 Days)</span>
              <span className="text-[9px] text-gray-400 font-mono">Live</span>
            </div>
            
            {/* Custom SVG Line Chart */}
            <div className="w-full h-24 flex items-end justify-between pt-3 pb-1 px-1 relative">
              {/* Background Grid Lines */}
              <div className="absolute inset-x-0 top-3 border-t border-gray-800/40"></div>
              <div className="absolute inset-x-0 top-1/2 border-t border-gray-800/40"></div>
              <div className="absolute inset-x-0 bottom-5 border-t border-gray-800/40"></div>

              {chartData.map((d, idx) => {
                const heightPct = d.amount > 0 ? (d.amount / maxAmount) * 75 : 4;
                return (
                  <div key={idx} className="flex flex-col items-center flex-1 group z-10">
                    <div className="relative w-full flex justify-center h-14 items-end">
                      {/* Glowing Bar */}
                      <div 
                        style={{ height: `${heightPct}%` }}
                        className="w-3 bg-gradient-to-t from-[#5B8DEF]/30 to-[#5B8DEF] rounded-t-sm group-hover:to-[#2DD4BF] group-hover:from-[#2DD4BF]/30 transition-all duration-300 relative"
                      >
                        {/* Tooltip */}
                        <div className="opacity-0 group-hover:opacity-100 absolute bottom-full mb-1 left-1/2 -translate-x-1/2 bg-[#0F1117] border border-[#202533] text-[9px] font-mono text-white px-1.5 py-0.5 rounded shadow-xl whitespace-nowrap transition-opacity pointer-events-none">
                          {formatCurrency(d.amount)}
                        </div>
                      </div>
                    </div>
                    <span className="text-[8px] font-mono text-gray-500 mt-1.5">{d.name}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 🛠️ 7-DAY REPAIR TRACKER (7-दिन रिपेयरिंगं ट्रैकर) */}
          {(() => {
            const sevenDaysAgo = new Date();
            sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
            sevenDaysAgo.setHours(0, 0, 0, 0);

            const repairTxList = transactions.filter(t => {
              const isRepair = t.productId === 'repair_service' || 
                               t.productId === 'repairing_frp_service' ||
                               t.categoryKey?.toLowerCase().includes('repair') ||
                               categories.find(c => c.key === t.categoryKey)?.name.toLowerCase().includes('repair');
              return t.type === 'sale' && isRepair && new Date(t.date) >= sevenDaysAgo;
            });

            const totalRepairEarnings = repairTxList.reduce((sum, t) => sum + t.unitPrice, 0);

            return (
              <div className="bg-[#171A24] border border-[#202533] p-3 rounded-xl relative overflow-hidden shadow-lg flex flex-col justify-between">
                <div className="absolute top-0 right-0 w-16 h-16 bg-emerald-500/5 rounded-bl-full flex items-center justify-center pointer-events-none">
                  <Wrench className="text-emerald-400 opacity-20" size={18} />
                </div>

                <div>
                  <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-[#202533]">
                    <div className="flex items-center gap-1.5">
                      <Wrench className="text-emerald-400" size={14} />
                      <h4 className="font-display font-bold text-white text-xs">
                        🛠️ 7-Day Repairing Tracker
                      </h4>
                    </div>
                    <span className="text-[8px] font-mono bg-emerald-500/10 text-emerald-400 px-1.5 py-0.5 rounded-full font-bold">
                      Live
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 mb-2.5">
                    <div className="bg-[#0F1117] border border-[#202533]/80 p-2 rounded-lg">
                      <span className="block text-[8px] font-mono uppercase text-gray-400">Repairs Done</span>
                      <span className="text-sm font-display font-bold text-white mt-0.5 block">
                        {repairTxList.length} <span className="text-[10px] text-gray-400 font-normal">jobs</span>
                      </span>
                    </div>
                    <div className="bg-[#0F1117] border border-[#202533]/80 p-2 rounded-lg">
                      <span className="block text-[8px] font-mono uppercase text-gray-400">Earnings</span>
                      <span className="text-sm font-display font-bold text-emerald-400 mt-0.5 block font-mono">
                        {formatCurrency(totalRepairEarnings)}
                      </span>
                    </div>
                  </div>

                  <span className="block text-[9px] font-mono uppercase tracking-wider text-gray-400 mb-1.5">
                    Recent Jobs
                  </span>
                  
                  {repairTxList.length === 0 ? (
                    <p className="text-[11px] text-gray-500 italic p-3 bg-[#0F1117]/50 rounded-lg text-center border border-dashed border-[#202533]">
                      No repairs in last 7 days.
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                      {repairTxList.map((t, idx) => {
                        const jobName = t.productName.startsWith('Repairing: ') 
                          ? t.productName.replace('Repairing: ', '') 
                          : t.productName;
                        return (
                          <div 
                            key={t.id || idx} 
                            className="bg-[#0F1117] border border-[#202533]/50 px-2 py-2 rounded-lg flex items-center justify-between text-[11px]"
                          >
                            <div className="min-w-0 pr-1.5">
                              <p className="font-semibold text-white truncate flex items-center gap-1">
                                <span className="w-1 h-1 rounded-full bg-emerald-400"></span>
                                {jobName}
                              </p>
                              <p className="text-[8px] text-gray-500 mt-0.5 font-mono truncate">
                                👤 {t.customerName || 'Walk-in'}
                              </p>
                            </div>
                            <span className="font-mono font-bold text-emerald-400 shrink-0 text-right text-[11px]">
                              +{formatCurrency(t.unitPrice)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}
      <div className="bg-[#171A24] border border-[#202533] rounded-xl overflow-hidden">
        <button
          onClick={() => setIsWarrantyTerminalOpen(!isWarrantyTerminalOpen)}
          className="w-full px-3 py-2 flex items-center justify-between hover:bg-[#1D212E] transition-colors text-left font-mono"
        >
          <div className="flex items-center gap-1.5">
            <RotateCcw className="text-[#2DD4BF]" size={14} />
            <div>
              <h4 className="font-display font-bold text-white text-[11px] uppercase tracking-wider">
                🛡️ Warranty Swap & Returns
              </h4>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <span className={`text-[8px] font-mono font-bold px-1.5 py-0.5 rounded-full ${isWarrantyTerminalOpen ? 'bg-[#2DD4BF]/10 text-[#2DD4BF]' : 'bg-gray-800 text-gray-400'}`}>
              {isWarrantyTerminalOpen ? 'ACTIVE' : 'EXPAND'}
            </span>
          </div>
        </button>

        {isWarrantyTerminalOpen && (
          <div className="p-4 border-t border-[#202533] space-y-4 bg-[#0F1117]/35">
            {claimSuccessMessage && (
              <div className="bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs p-3 rounded-xl flex items-center gap-2 font-medium">
                <CheckCircle2 size={15} />
                <span>{claimSuccessMessage}</span>
              </div>
            )}

            {/* 1. SELECT PRODUCT WITH WARRANTY */}
            <div className="space-y-1.5">
              <label className="block text-[10px] font-mono uppercase tracking-wider text-[#2DD4BF] font-semibold">
                1. Select Product to Replace
              </label>
              {warrantyProducts.length === 0 ? (
                <p className="text-xs text-gray-500 italic p-3 bg-[#0F1117] rounded-xl text-center border border-[#202533]">
                  No products with warranty configured yet. Go to Inventory to set warranty months!
                </p>
              ) : (
                <select
                  value={claimProductId}
                  onChange={(e) => {
                    setClaimProductId(e.target.value);
                    setClaimCustomerSearch('');
                  }}
                  className="w-full bg-[#0F1117] border border-[#202533] rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-[#5B8DEF]"
                >
                  <option value="">-- Choose Product --</option>
                  {warrantyProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (SKU: {p.sku}) | Stock: {p.quantity} | Defective: {p.defectiveQuantity || 0}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {claimProductId && (
              <>
                {/* 2. SEARCH TRANSACTION & VERIFY CUSTOMER */}
                <div className="space-y-2 bg-[#0F1117] p-3 rounded-xl border border-[#202533]">
                  <div className="flex justify-between items-center">
                    <label className="block text-[10px] font-mono uppercase text-gray-400">
                      2. Verify Sale Record
                    </label>
                    <span className="text-[8px] text-[#5B8DEF] font-mono uppercase">Optional Finder</span>
                  </div>

                  <input
                    type="text"
                    placeholder="Search Customer Name, Phone, or Order ID..."
                    value={claimCustomerSearch}
                    onChange={(e) => setClaimCustomerSearch(e.target.value)}
                    className="w-full bg-[#171A24] border border-[#202533] rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#5B8DEF]"
                  />

                  {/* Matching results */}
                  <div className="space-y-1.5 max-h-36 overflow-y-auto pt-1.5">
                    {matchedSales.length === 0 ? (
                      <div className="text-[10px] text-gray-500 italic text-center py-2 bg-[#171A24]/40 rounded-lg">
                        No direct matching sale record found. You can still do a direct swap below!
                      </div>
                    ) : (
                      matchedSales.map((tx) => {
                        // Check if warranty is still valid based on transaction date and product warrantyMonths
                        const targetProd = products.find(p => p.id === claimProductId);
                        let isStillValid = true;
                        let expiryString = 'N/A';
                        if (targetProd?.warrantyMonths) {
                          const saleDate = new Date(tx.date);
                          const expiryDate = new Date(saleDate);
                          expiryDate.setMonth(expiryDate.getMonth() + targetProd.warrantyMonths);
                          isStillValid = new Date() <= expiryDate;
                          expiryString = expiryDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
                        }

                        return (
                          <div 
                            key={tx.id} 
                            className="bg-[#171A24] border border-[#202533]/50 p-2 rounded-lg flex flex-col gap-1 text-[11px]"
                          >
                            <div className="flex justify-between items-center">
                              <span className="font-mono font-bold text-white">{tx.id.toUpperCase()}</span>
                              <span className={`text-[9px] font-bold font-mono px-1.5 py-0.5 rounded ${isStillValid ? 'bg-emerald-500/10 text-emerald-400' : 'bg-red-500/10 text-red-400'}`}>
                                {isStillValid ? '🛡️ WARRANTY VALID' : '❌ WARRANTY EXPIRED'}
                              </span>
                            </div>
                            <div className="flex justify-between text-[10px] text-gray-400">
                              <span>Customer: {tx.customerName || 'Walk-in'} {tx.customerPhone ? `(${tx.customerPhone})` : ''}</span>
                              <span className="font-mono text-gray-500">Expires: {expiryString}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                if (!isStillValid) {
                                  const proceed = window.confirm("⚠️ This purchase's warranty period has expired. Do you still want to issue a complimentary replacement swap?");
                                  if (!proceed) return;
                                }
                                handleProcessWarrantyClaim(tx);
                              }}
                              className="mt-1 w-full bg-[#202533] hover:bg-[#2B3245] border border-gray-800 text-white font-medium py-1 rounded text-[10px] transition-colors"
                            >
                              Select & Replace with this Bill
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* 3. REASON FOR DEFECT & DIRECT SWAP */}
                <div className="space-y-3.5 pt-1">
                  <div>
                    <label className="block text-[10px] font-mono uppercase text-gray-400 mb-1">
                      3. Reason for Return
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Battery bulged, charger not working, sound cracking..."
                      value={claimNotes}
                      onChange={(e) => setClaimNotes(e.target.value)}
                      className="w-full bg-[#0F1117] border border-[#202533] rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#5B8DEF]"
                    />
                  </div>

                  {/* DIRECT SWAP BUTTON FOR CASES WITHOUT PAST TRANSACTIONS */}
                  <div className="pt-1.5 border-t border-gray-800">
                    <p className="text-[10px] text-gray-400 mb-2 leading-relaxed">
                      If the customer doesn't have a matching digital bill, you can perform a direct instant swap below. Enter customer details to include in receipt:
                    </p>
                    <div className="grid grid-cols-2 gap-2 mb-3">
                      <div>
                        <label className="block text-[9px] font-mono text-gray-500 mb-1 uppercase">Name</label>
                        <input
                          type="text"
                          id="direct_customer_name"
                          placeholder="Customer Name"
                          className="w-full bg-[#0F1117] border border-[#202533] rounded-lg px-2 py-1 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[9px] font-mono text-gray-500 mb-1 uppercase">Mobile No.</label>
                        <input
                          type="text"
                          id="direct_customer_phone"
                          placeholder="Phone Number"
                          className="w-full bg-[#0F1117] border border-[#202533] rounded-lg px-2 py-1 text-xs text-white"
                        />
                      </div>
                    </div>
                    
                    <button
                      type="button"
                      onClick={() => {
                        const nameEl = document.getElementById('direct_customer_name') as HTMLInputElement;
                        const phoneEl = document.getElementById('direct_customer_phone') as HTMLInputElement;
                        handleProcessWarrantyClaim(
                          null,
                          nameEl?.value || 'Walk-in Customer',
                          phoneEl?.value || ''
                        );
                      }}
                      className="w-full bg-gradient-to-r from-emerald-500 to-[#2DD4BF] hover:from-emerald-600 hover:to-teal-500 text-[#0F1117] font-bold py-2.5 rounded-xl text-xs transition-all flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-500/10"
                    >
                      <RotateCcw size={14} />
                      Process Direct Swap Replacement
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>

        {/* RIGHT COLUMN: QUICK SALES TERMINAL */}
        <div id="quick-sales-terminal-section" className="lg:col-span-7 xl:col-span-7 space-y-5">
          {/* QUICK SALES TERMINAL */}
          <div className="bg-[#171A24] border border-[#202533] p-3.5 rounded-2xl relative overflow-hidden ring-1 ring-orange-500/20">
        <div className="absolute top-0 right-0 w-32 h-32 bg-gradient-to-br from-[#5B8DEF]/5 to-[#2DD4BF]/5 pointer-events-none"></div>
        
        <div className="flex items-center justify-between border-b border-[#202533] pb-3 mb-4">
          <div className="flex items-center gap-2">
            <ShoppingBag className="text-orange-400" size={18} />
            <h4 className="font-display font-bold text-white text-sm">Quick Sales Terminal (POS Billing)</h4>
          </div>
          <span className="text-[10px] font-mono bg-orange-500/15 text-orange-400 border border-orange-500/30 px-2 py-0.5 rounded-md font-bold">
            BILLING COUNTER
          </span>
        </div>

        <form onSubmit={handleProcessSale} className="space-y-4">
          {/* GLOBAL SMART SEARCH */}
          <div className="space-y-2">
            <label className="block text-[10px] font-mono uppercase tracking-wider text-[#5B8DEF] font-semibold">
              🔍 Smart Product Search (Name, Model, or Compatibility)
            </label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" size={14} />
              <input
                id="pos-terminal-search-input"
                type="text"
                placeholder="Search Model or Scan Barcode (e.g. Realme C3, Oppo A5s, Battery...)"
                value={globalSearchQuery}
                onChange={(e) => {
                  setGlobalSearchQuery(e.target.value);
                  if (e.target.value.trim()) {
                    setActiveCategoryKey(''); // Temporarily disable category filter
                  } else {
                    setActiveCategoryKey(categories[0]?.key || '');
                  }
                  setSelectedProductId('');
                }}
                className="w-full bg-[#0F1117] border border-[#202533] rounded-xl pl-9 pr-4 py-2 text-xs text-white focus:outline-none focus:border-[#5B8DEF]"
              />
              {globalSearchQuery && (
                <button 
                  type="button"
                  onClick={() => {
                    setGlobalSearchQuery('');
                    setActiveCategoryKey(categories[0]?.key || '');
                  }}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white"
                >
                  <X size={12} />
                </button>
              )}
            </div>
          </div>

          {/* CATEGORY GRID SELECTION */}
          {!globalSearchQuery && (
            <div className="space-y-2">
              <label className="block text-[10px] font-mono uppercase tracking-wider text-[#5B8DEF] font-semibold">1. Browse by Category</label>
              <div className="grid grid-cols-2 gap-2">
                {categories.map((cat) => {
                const isActive = activeCategoryKey === cat.key;
                const count = products.filter(p => p.categoryKey === cat.key).length;
                return (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => {
                      setActiveCategoryKey(cat.key);
                      setSelectedProductId('');
                    }}
                    className={`p-2.5 rounded-xl flex items-center gap-2 transition-all text-left active:scale-[0.97] border ${
                      isActive 
                        ? 'text-[#0F1117] font-bold border-transparent' 
                        : 'bg-[#0F1117] border-[#202533] text-gray-300 hover:text-white hover:border-gray-700'
                    }`}
                    style={isActive ? {
                      background: `linear-gradient(135deg, ${cat.gradientFrom}, ${cat.gradientTo})`
                    } : undefined}
                  >
                    <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${isActive ? 'bg-white/25' : 'bg-[#171A24]'}`}>
                      <CategoryIcon name={cat.icon} size={14} className={isActive ? 'text-[#0F1117]' : 'text-gray-400'} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs truncate leading-tight">{cat.name}</p>
                      <p className={`text-[8px] font-mono ${isActive ? 'text-[#0F1117]/85' : 'text-gray-500'}`}>{count} Assets</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

          {/* BRAND SELECTION FOR FOLDERS */}
          {!globalSearchQuery && activeCategoryKey === 'folder' && (
            <div className="space-y-2 animate-in fade-in slide-in-from-left-2">
              <div className="flex justify-between items-center">
                <label className="block text-[10px] font-mono uppercase tracking-wider text-[#5B8DEF] font-semibold">
                  2. Browse Brand
                </label>
                {selectedBrand && (
                  <button 
                    type="button" 
                    onClick={() => setSelectedBrand('')}
                    className="text-[9px] text-gray-500 hover:text-white"
                  >
                    Clear Brand
                  </button>
                )}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {MOBILE_BRANDS.map((brand) => {
                  const isBrandActive = selectedBrand === brand;
                  const brandCount = products.filter(p => p.categoryKey === 'folder' && p.brand === brand).length;
                  if (brandCount === 0) return null;
                  return (
                    <button
                      key={brand}
                      type="button"
                      onClick={() => {
                        setSelectedBrand(isBrandActive ? '' : brand);
                        setSelectedProductId('');
                      }}
                      className={`px-2 py-2 rounded-xl text-[10px] font-bold transition-all border ${
                        isBrandActive 
                          ? 'bg-[#5B8DEF] border-[#5B8DEF] text-[#0F1117]' 
                          : 'bg-[#0F1117] border-[#202533] text-gray-400 hover:text-white'
                      }`}
                    >
                      {brand}
                      <span className={`block text-[8px] font-mono mt-0.5 opacity-70`}>{brandCount} Items</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* CHOOSE CORRESPONDING PRODUCT */}
          {activeCategoryKey && (
            isRepairingCategory ? (
              <div className="space-y-3.5 pt-1">
                <div className="flex justify-between items-center">
                  <label className="block text-[10px] font-mono uppercase tracking-wider text-[#2DD4BF] font-semibold">
                    2. Describe Repair Work
                  </label>
                  <span className="text-[9px] text-emerald-400 font-mono">Service Mode Active</span>
                </div>

                <div className="space-y-3 bg-[#0F1117] p-3 rounded-xl border border-[#202533]">
                  <div>
                    <textarea
                      rows={2}
                      placeholder="Describe work (e.g. IC change, Charging socket replacement, Display glass change, Speaker repaired...)"
                      value={repairWork}
                      onChange={(e) => setRepairWork(e.target.value)}
                      className="w-full bg-[#171A24] border border-[#202533] rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#5B8DEF]"
                      required
                    />
                  </div>

                  {/* Popular quick presets */}
                  <div>
                    <span className="block text-[9px] font-mono uppercase text-gray-500 mb-2">
                      ⚡ Quick Presets
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        'IC Change',
                        'Charging Connector',
                        'Display Combo Replace',
                        'Mic & Speaker Repaired',
                        'Battery Change',
                        'Software Flashing',
                        'FRP / Unlocking'
                      ].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setRepairWork(preset)}
                          className={`px-2.5 py-1 text-[10px] rounded-lg transition-all border ${
                            repairWork === preset
                              ? 'bg-[#2DD4BF]/15 border-[#2DD4BF] text-[#2DD4BF] font-semibold'
                              : 'bg-[#171A24] hover:bg-gray-800 text-gray-400 border-[#202533]'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Repair Service Charge Input directly */}
                <div className="pt-2 border-t border-gray-800">
                  <label className="block text-[10px] font-mono uppercase text-gray-400 mb-1">
                    Repairing Charges (₹)
                  </label>
                  <input
                    type="number"
                    min="1"
                    placeholder="Enter repairing cost (e.g. 350)"
                    value={salePriceInput}
                    onChange={(e) => setSalePriceInput(e.target.value)}
                    className="w-full bg-[#0F1117] border border-[#202533] rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-[#5B8DEF] font-mono"
                    required
                  />
                </div>

                {/* ADD REPAIR TO BILL BUTTON */}
                <button
                  type="button"
                  onClick={addToCart}
                  disabled={!repairWork.trim() || !salePriceInput || parseFloat(salePriceInput) <= 0 || !canSell}
                  className="mt-3 w-full bg-[#1A1F2E] hover:bg-[#252C3D] border border-gray-800 text-emerald-400 font-bold py-2.5 rounded-xl text-xs flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40"
                >
                  <PlusCircle size={14} /> {!canSell ? 'Permission Denied' : 'Add Repair to Bill'}
                </button>
              </div>
            ) : (
              <div className="space-y-2 pt-1">
              <div className="flex justify-between items-center">
                <label className="block text-[10px] font-mono uppercase tracking-wider text-[#2DD4BF] font-semibold">
                  {globalSearchQuery ? 'Matching Assets' : '2. Choose Stock Asset'}
                </label>
                {globalSearchQuery && (
                  <span className="text-[9px] text-gray-500 font-mono">Found {terminalProducts.length} items</span>
                )}
              </div>

              {terminalProducts.length > 0 && terminalProducts.every(p => p.quantity <= 0) && (
                <div className="bg-rose-500/10 border border-rose-500/30 p-2.5 rounded-xl flex items-center gap-2 text-rose-400 text-xs font-mono">
                  <AlertTriangle size={14} className="shrink-0" />
                  <span>🚨 NO STOCK AVAILABLE!</span>
                </div>
              )}

              <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                {terminalProducts.length === 0 ? (
                  <div className="text-center p-6 bg-[#0F1117] rounded-xl border border-[#202533] space-y-2">
                    <p className="text-xs text-gray-400 italic">No matching products found.</p>
                    {globalSearchQuery && (
                      <p className="text-[10px] text-gray-500 leading-relaxed">
                        Try searching for a different model name or brand.
                      </p>
                    )}
                  </div>
                ) : (
                  terminalProducts.map((p) => {
                    const isSelected = selectedProductId === p.id;
                    return (
                      <div key={p.id} className="space-y-1">
                        <button
                          type="button"
                          onClick={() => setSelectedProductId(p.id)}
                          className={`w-full p-2.5 rounded-xl flex items-center justify-between text-left transition-all border text-xs active:scale-[0.98] ${
                            isSelected 
                              ? 'bg-[#202636] border-[#5B8DEF] text-white shadow-md' 
                              : p.quantity <= 0
                                ? 'bg-rose-950/5 border-rose-950/20 text-gray-400 hover:border-rose-900/30'
                                : 'bg-[#0F1117] border-[#202533] text-gray-300 hover:border-gray-800'
                          }`}
                        >
                          <div className="min-w-0 pr-2">
                            <div className="flex items-center gap-2">
                              <p className="font-semibold truncate text-white">
                                {p.isFolder ? `${p.primaryModel} Folder` : p.name}
                              </p>
                              {p.isCompatibilityMatch && (
                                <span className="bg-[#5B8DEF]/20 text-[#5B8DEF] text-[8px] font-bold px-1.5 py-0.5 rounded border border-[#5B8DEF]/30 uppercase tracking-tighter">COMPATIBLE</span>
                              )}
                            </div>
                            
                            {p.isFolder && p.compatibility && p.compatibility.length > 0 && (
                              <p className="text-[9px] text-[#2DD4BF] font-medium truncate mt-0.5">
                                Fits: {p.primaryModel}, {p.compatibility.join(', ')}
                              </p>
                            )}

                            <p className="text-[9px] font-mono text-gray-400 mt-0.5 flex items-center gap-2 flex-wrap">
                              <span>SKU: {p.sku}</span>
                              <span>|</span>
                              {p.quantity <= 0 ? (
                                <span className="text-rose-500 font-bold uppercase tracking-wider bg-rose-500/10 px-1 py-0.2 rounded text-[8px] border border-rose-500/20">OUT OF STOCK</span>
                              ) : (
                                <span className={p.quantity < 5 ? 'text-amber-400 font-bold' : ''}>{p.quantity} units left</span>
                              )}
                            </p>
                          </div>
                          <div className="text-right flex-shrink-0">
                            <p className="font-mono font-bold text-[#2DD4BF]">{formatCurrency(p.recommendedSellPrice)}</p>
                            {isAdmin && (
                              <p className="text-[8px] text-gray-500">Cost: {formatCurrency(p.purchaseCost)}</p>
                            )}
                          </div>
                        </button>

                        {isSelected && p.isCompatibilityMatch && (
                          <div className="mx-2 bg-amber-500/10 border border-amber-500/20 p-2.5 rounded-lg flex items-start gap-2 animate-in fade-in slide-in-from-top-1">
                            <Info size={12} className="text-amber-400 mt-0.5 shrink-0" />
                            <p className="text-[10px] text-amber-200 leading-normal">
                              ⚠️ <strong className="text-white">Case B Reverse Match:</strong> Dedicated <strong className="text-white">"{p.matchedModel}"</strong> folder is not in stock. However, the <strong className="text-white">"{p.primaryModel}"</strong> folder is 100% Compatible.
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
            )
          )}

          {selectedProduct && (
            <div className="bg-[#0F1117]/80 rounded-xl p-3 border border-[#202533] space-y-2.5">
              {/* Product Specifications & Guardrails */}
              <div className="grid grid-cols-2 gap-2 text-xs">
                {isAdmin && (
                  <div>
                    <span className="text-gray-500 block">Unit Cost:</span>
                    <span className="font-mono text-white">{formatCurrency(selectedProduct.purchaseCost)}</span>
                  </div>
                )}
                <div>
                  <span className="text-gray-500 block">Secure Floor (Min):</span>
                  <span className="font-mono text-[#EF4444] font-semibold">{formatCurrency(priceFloor)}</span>
                </div>
                <div>
                  <span className="text-gray-500 block">Recommended Price:</span>
                  <span className="font-mono text-[#2DD4BF]">{formatCurrency(selectedProduct.recommendedSellPrice)}</span>
                </div>
                <div>
                  <span className="text-gray-500 block">In Stock:</span>
                  <span className={`font-mono font-bold ${selectedProduct.quantity < 5 ? 'text-amber-400' : 'text-gray-300'}`}>
                    {selectedProduct.quantity} units
                  </span>
                </div>
              </div>

              {/* SMART INFO FOR DIRECT MATCH (CASE A) */}
              {selectedProduct.isFolder && selectedProduct.compatibility && selectedProduct.compatibility.length > 0 && (
                <div className="bg-[#5B8DEF]/10 border border-[#5B8DEF]/30 rounded-xl p-2.5 flex items-start gap-2.5">
                  <PlusCircle size={14} className="text-[#5B8DEF] mt-0.5 shrink-0" />
                  <div className="text-[10px] leading-relaxed">
                    <span className="text-[#5B8DEF] font-bold uppercase tracking-wider block mb-0.5">Smart Info: Universal Model</span>
                    <p className="text-gray-300">
                      This folder also fits: <strong className="text-white">{selectedProduct.compatibility.join(', ')}</strong>. 
                      You can safely use this for these models to reduce dead stock.
                    </p>
                  </div>
                </div>
              )}

              {/* WARRANTY INDICATOR AT POINT OF SALE */}
              {selectedProduct.warrantyMonths ? (
                <div className="bg-[#10B981]/15 border border-[#10B981]/35 rounded-xl p-2.5 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-1.5 text-emerald-400">
                    <span className="text-sm">🛡️</span>
                    <div>
                      <span className="font-semibold block">Active Warranty Included</span>
                      <span className="text-[9px] text-gray-400 block font-mono">From today for {selectedProduct.warrantyMonths} Months</span>
                    </div>
                  </div>
                  <span className="font-mono text-emerald-400 font-bold bg-[#0F1117] px-2 py-1 rounded border border-emerald-500/20 text-[10px] shrink-0">
                    Till {(() => {
                      const d = new Date();
                      d.setMonth(d.getMonth() + (selectedProduct.warrantyMonths || 0));
                      return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
                    })()}
                  </span>
                </div>
              ) : null}

              {/* QUANTITY AND SALES PRICE INPUTS */}
              <div className="grid grid-cols-2 gap-3 pt-1 border-t border-gray-800">
                <div>
                  <label className="block text-[10px] font-mono uppercase text-gray-400 mb-1">Quantity</label>
                  <input
                    type="number"
                    min="1"
                    max={selectedProduct.quantity}
                    value={saleQty}
                    onChange={(e) => setSaleQty(parseInt(e.target.value) || 0)}
                    className="w-full bg-[#171A24] border border-[#202533] rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#5B8DEF] font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono uppercase text-gray-400 mb-1">Sale Price (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={salePriceInput}
                    onChange={(e) => setSalePriceInput(e.target.value)}
                    className="w-full bg-[#171A24] border border-[#202533] rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#5B8DEF] font-mono"
                    required
                  />
                </div>
              </div>

              {/* REAL-TIME DRAFT VALUES PANEL */}
              {!isBelowFloor && !isOutOfStock && !isInvalidQty && (
                <div className="bg-[#2DD4BF]/5 border border-[#2DD4BF]/20 rounded-lg p-2 flex justify-between items-center text-xs">
                  <div>
                    <span className="text-gray-400">Est. Revenue:</span>
                    <span className="font-mono text-white ml-1.5 font-semibold">{formatCurrency(terminalDraft.revenue)}</span>
                  </div>
                  <div>
                    <span className="text-gray-400">Profit:</span>
                    <span className={`font-mono ml-1.5 font-bold ${terminalDraft.profit >= 0 ? 'text-[#2DD4BF]' : 'text-[#EF4444]'}`}>
                      {formatCurrency(terminalDraft.profit)} ({terminalDraft.margin.toFixed(0)}%)
                    </span>
                  </div>
                </div>
              )}

              {/* FLOOR SAFEGUARD BARRIER WARNING */}
              {isBelowFloor && (
                <div className="bg-gradient-to-r from-red-950/40 to-red-900/20 border border-red-500/50 p-2.5 rounded-lg">
                  <div className="flex gap-2 items-start text-red-400 text-xs">
                    <AlertTriangle className="flex-shrink-0 mt-0.5" size={14} />
                    <div>
                      <p className="font-semibold">Secured Floor Breach Alert</p>
                      <p className="text-[11px] text-gray-300 mt-0.5">
                        Selling below ₹{priceFloor} is prohibited. Set a price equal or greater than the cost/floor limit to complete this order.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* OUT OF STOCK WARNING */}
              {isOutOfStock && (
                <div className="bg-amber-950/20 border border-amber-500/40 p-2.5 rounded-lg">
                  <div className="flex gap-2 items-start text-amber-400 text-xs">
                    <AlertTriangle className="flex-shrink-0 mt-0.5" size={14} />
                    <div>
                      <p className="font-semibold">Insufficient Deficit Alert</p>
                      <p className="text-[11px] text-gray-300 mt-0.5">
                        Only {selectedProduct.quantity} units are remaining in stock. You cannot sell {saleQty} units.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* ADD TO BILL / CART BUTTON */}
              <button
                type="button"
                onClick={addToCart}
                disabled={isBelowFloor || isOutOfStock || isInvalidQty || !canSell}
                className="w-full bg-[#1A1F2E] hover:bg-[#252C3D] border border-gray-800 text-[#2DD4BF] font-bold py-2.5 rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <PlusCircle size={15} /> {!canSell ? 'Permission Denied' : 'Add Product to Bill'}
              </button>
            </div>
          )}

          {/* 🛒 CURRENT BILL / CART DISPLAY */}
          {cart.length > 0 && (
            <div className="bg-[#0F1117]/60 border border-[#202533] rounded-xl p-3.5 space-y-3">
              <div className="flex justify-between items-center border-b border-gray-800 pb-2">
                <span className="text-[11px] font-mono uppercase text-[#2DD4BF] font-semibold flex items-center gap-1.5">
                  🛒 Final Bill Items ({cart.length})
                </span>
                <button
                  type="button"
                  onClick={clearCart}
                  className="text-[9px] font-mono text-rose-400 hover:text-rose-300 uppercase tracking-wider"
                >
                  Clear All
                </button>
              </div>

              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {cart.map((item) => (
                  <div key={item.id} className="bg-[#171A24] border border-[#202533] p-2.5 rounded-lg flex justify-between items-center">
                    <div className="min-w-0 pr-2">
                      <p className="text-xs font-semibold text-white truncate">{item.productName}</p>
                      <p className="text-[10px] font-mono text-gray-400 mt-0.5">
                        {item.quantity} x {formatCurrency(item.unitPrice)} 
                        {item.warrantyMonths ? ` | 🛡️ ${item.warrantyMonths}M Warranty` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono font-bold text-white text-xs">{formatCurrency(item.quantity * item.unitPrice)}</span>
                      <button
                        type="button"
                        onClick={() => removeFromCart(item.id)}
                        className="p-1 text-gray-500 hover:text-rose-400 transition-colors"
                        title="Remove Item"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex justify-between items-center bg-[#171A24] p-2.5 rounded-lg border border-gray-800 font-mono text-xs">
                <span className="text-gray-400">Total Bill Amount:</span>
                <span className="text-sm font-bold text-[#2DD4BF]">
                  {formatCurrency(cart.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0))}
                </span>
              </div>
            </div>
          )}

          {/* PAYMENT MODE, CUSTOMER DETAILS & WHATSAPP RECEIPT */}
          {cart.length > 0 && (
            <div className="space-y-4 pt-3 border-t border-[#202533]">
              {/* PAYMENT MODE (5 Professional Options) */}
              <div>
                <label className="block text-[10px] font-mono uppercase text-gray-400 mb-2">
                  💳 Payment Mode
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                  {['Cash', 'UPI', 'Card', 'Bank Transfer', 'Store Credit'].map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setPaymentMode(mode)}
                      className={`py-2 px-2 rounded-xl text-[10px] font-semibold text-center transition-all border ${
                        paymentMode === mode
                          ? 'bg-[#2DD4BF] border-[#2DD4BF] text-[#0F1117] shadow-lg shadow-[#2DD4BF]/10 font-bold'
                          : 'bg-[#0F1117] border-[#202533] text-gray-300 hover:bg-gray-800'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              {/* CUSTOMER DETAILS */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-mono uppercase text-gray-400 mb-1">
                    👤 Customer Name
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Rahul Kumar (Optional)"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full bg-[#0F1117] border border-[#202533] rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#5B8DEF]"
                  />
                </div>

                {/* WHATSAPP RECEIPT TOGGLE */}
                <div>
                  <label className="block text-[10px] font-mono uppercase text-gray-400 mb-1">
                    💬 WhatsApp Receipt?
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setSendWhatsApp(true)}
                      className={`flex-1 py-2 rounded-xl text-xs font-semibold border transition-all ${
                        sendWhatsApp
                          ? 'bg-emerald-500/15 border-emerald-500 text-emerald-400 font-bold'
                          : 'bg-[#0F1117] border-[#202533] text-gray-400 hover:bg-gray-800'
                      }`}
                    >
                      ✅ Yes
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSendWhatsApp(false);
                        setCustomerPhone('');
                      }}
                      className={`flex-1 py-2 rounded-xl text-xs font-semibold border transition-all ${
                        !sendWhatsApp
                          ? 'bg-gray-800 border-gray-600 text-gray-300'
                          : 'bg-[#0F1117] border-[#202533] text-gray-400 hover:bg-gray-800'
                      }`}
                    >
                      ❌ No
                    </button>
                  </div>
                </div>
              </div>

              {/* WHATSAPP PHONE NUMBER INPUT */}
              {sendWhatsApp && (
                <div className="bg-[#10B981]/5 border border-dashed border-[#10B981]/30 p-3 rounded-xl space-y-2 animate-fadeIn">
                  <label className="block text-[10px] font-mono uppercase text-[#2DD4BF] font-semibold">
                    📱 Customer Mobile Number (WhatsApp)
                  </label>
                  <div className="flex">
                    <span className="bg-[#0F1117] border border-[#202533] border-r-0 rounded-l-xl px-3 py-2 text-xs text-gray-500 font-mono flex items-center">
                      +91
                    </span>
                    <input
                      type="tel"
                      pattern="[0-9]{10}"
                      placeholder="Enter 10-digit mobile number"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                      className="w-full bg-[#0F1117] border border-[#202533] rounded-r-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#5B8DEF] font-mono"
                      required={sendWhatsApp}
                    />
                  </div>
                  <p className="text-[9px] text-gray-400">
                    Entering a 10-digit number will let you trigger standard WhatsApp delivery for *Shivaji Tech Solutions*.
                  </p>
                </div>
              )}

              {/* NOTES */}
              <div>
                <label className="block text-[10px] font-mono uppercase text-gray-400 mb-1">POS Checkout Notes</label>
                <input
                  type="text"
                  placeholder="e.g. Regular client, extra packing discount, etc."
                  value={saleNotes}
                  onChange={(e) => setSaleNotes(e.target.value)}
                  className="w-full bg-[#0F1117] border border-[#202533] rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#5B8DEF]"
                />
              </div>

              {/* FINAL SALE SUBMIT BUTTON */}
              <button
                type="submit"
                className="w-full bg-gradient-to-r from-[#5B8DEF] to-[#2DD4BF] text-[#0F1117] font-semibold text-xs uppercase tracking-wider py-2.5 rounded-xl transition-all active:scale-[0.98] flex items-center justify-center gap-1.5 shadow-lg shadow-[#2DD4BF]/10"
              >
                <CheckCircle2 size={15} /> Process & Print Final Receipt (₹{cart.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0)})
              </button>
            </div>
          )}
        </form>
      </div>

      {/* SYSTEM LOW-STOCK DEFICIT FLAGS */}
      {stats.lowStockItems.length > 0 && (
        <div className="bg-[#171A24] border border-amber-500/20 p-4 rounded-2xl">
          <div className="flex items-center gap-2 mb-3 text-amber-400">
            <AlertTriangle size={16} />
            <h4 className="font-display font-bold text-sm">Inventory Critical Restock Needed</h4>
          </div>
          <div className="space-y-2.5">
            {stats.lowStockItems.map((p) => {
              const cat = categories.find(c => c.key === p.categoryKey);
              return (
                <div key={p.id} className="bg-[#0F1117] rounded-xl p-3 border border-amber-500/10 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div 
                      className="w-8 h-8 rounded-lg flex items-center justify-center"
                      style={{ background: `linear-gradient(135deg, ${cat?.gradientFrom || '#333'}, ${cat?.gradientTo || '#555'})` }}
                    >
                      <CategoryIcon name={cat?.icon || 'Layers'} className="text-white" size={14} />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-white">{p.name}</p>
                      <p className="text-[10px] font-mono text-gray-400">
                        SKU: {p.sku}{isAdmin ? ` | Cost: ${formatCurrency(p.purchaseCost)}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-xs text-amber-400 font-mono font-bold block">{p.quantity} left</span>
                    <button
                      onClick={() => {
                        // Switch active view to Inventory tab
                        setActiveTab('inventory');
                        // Prepopulate the edit product state
                        if (setSelectedProductForEdit) {
                          setSelectedProductForEdit(p);
                        }
                      }}
                      className="text-[10px] text-[#5B8DEF] font-mono underline hover:text-[#2DD4BF] active:scale-95 transition-all"
                    >
                      Restock Asset
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
        </div>
      </div>

      {/* SHIVAJI TECH SOLUTIONS DIGITAL RECEIPT POP-UP */}
      {showReceiptModal && receiptDetails && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-4">
          <div className="bg-[#171A24] border-2 border-emerald-500/20 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl relative animate-fadeIn text-white">
            {/* Close button */}
            <button 
              onClick={() => {
                setShowReceiptModal(false);
                setReceiptDetails(null);
              }}
              className="absolute top-4 right-4 text-gray-400 hover:text-white transition-colors"
            >
              <X size={18} />
            </button>

            {/* Header */}
            <div className="text-center pb-2 border-b border-[#202533]">
              <h3 className="font-display font-extrabold text-white text-lg tracking-tight uppercase">Shivaji Mobile & Solutions</h3>
              <p className="text-xs text-emerald-400 font-mono mt-1">✓ Digital Bill Generated Successfully</p>
            </div>

            {/* Quick Summary Box */}
            <div className="bg-[#0F1117] p-3.5 rounded-xl border border-[#202533] space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-gray-400">Customer (ग्राहक):</span>
                <span className="font-semibold text-white">{receiptDetails.customerName || 'Walk-in Customer'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-400">Product (सामान):</span>
                <span className="font-semibold text-white truncate max-w-[180px]">{receiptDetails.productName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-400">Payment Mode (भुगतान):</span>
                <span className="font-mono bg-emerald-500/10 text-emerald-400 px-2 py-0.5 rounded text-[10px] font-bold">
                  {receiptDetails.paymentMode}
                </span>
              </div>
              <div className="flex justify-between border-t border-gray-800 pt-2.5 text-sm font-extrabold text-[#2DD4BF]">
                <span>Total Amount (कुल राशि):</span>
                <span className="font-mono text-[15px]">₹{receiptDetails.totalPrice}</span>
              </div>
            </div>

            {/* Editable Phone Input Section inside the Modal */}
            <div className="space-y-1.5 bg-[#0F1117] p-3 rounded-xl border border-[#202533]">
              <label className="block text-[11px] font-semibold text-emerald-400 font-mono uppercase tracking-wider">
                📱 Customer WhatsApp Number (मोबाइल नंबर)
              </label>
              <div className="flex">
                <span className="bg-[#171A24] border border-[#202533] border-r-0 rounded-l-xl px-3 py-2 text-xs text-gray-400 font-mono flex items-center">
                  +91
                </span>
                <input
                  type="tel"
                  placeholder="Enter 10 or 12-digit number"
                  value={modalPhone}
                  onChange={(e) => setModalPhone(e.target.value.replace(/\D/g, '').slice(0, 12))}
                  className="w-full bg-[#171A24] border border-[#202533] rounded-r-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500 font-mono"
                />
              </div>
              <p className="text-[10px] text-gray-500">You can edit the customer's phone number here before sending!</p>
            </div>

            {/* WHATSAPP ACTION BUTTONS */}
            <div className="space-y-2.5 pt-1">
              {/* PRIMARY GREEN ACTION: WHATSAPP IMAGE */}
              <button
                type="button"
                disabled={isCopyingImage}
                onClick={() => handleCopyReceiptAndWhatsApp('sale-receipt-capture-area', modalPhone, customReceiptText)}
                className="w-full bg-[#25D366] hover:bg-[#20ba5a] text-[#0F1117] font-extrabold text-xs py-3 rounded-xl flex items-center justify-center gap-2 active:scale-95 transition-all shadow-lg shadow-emerald-500/10 disabled:opacity-50"
              >
                {isCopyingImage ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-[#0F1117] border-t-transparent rounded-full animate-spin"></div>
                    <span>Generating Photo Invoice...</span>
                  </>
                ) : (
                  <>
                    <span className="text-sm">📸</span>
                    <span>Send Photo Receipt on WhatsApp (फ़ोटो रसीद भेजें) 🚀</span>
                  </>
                )}
              </button>

              {/* SECONDARY WHATSAPP TEXT ACTION */}
              <button
                type="button"
                onClick={() => {
                  const formattedPhone = formatWhatsAppPhone(modalPhone);
                  const waUrl = formattedPhone 
                    ? `https://api.whatsapp.com/send?phone=${formattedPhone}&text=${encodeURIComponent(customReceiptText)}`
                    : `https://api.whatsapp.com/send?text=${encodeURIComponent(customReceiptText)}`;
                  window.open(waUrl, '_blank');
                  
                  setSaleSuccessMessage(`Successfully launched WhatsApp text receipt!`);
                  setShowReceiptModal(false);
                  setReceiptDetails(null);
                  setTimeout(() => setSaleSuccessMessage(''), 4000);
                }}
                className="w-full bg-gray-800 hover:bg-gray-700 text-gray-200 font-semibold text-xs py-2 rounded-xl flex items-center justify-center gap-1.5 transition-colors border border-gray-700"
              >
                <span>💬 Send Text Receipt Only (मैसेज रसीद भेजें)</span>
              </button>

              {/* PRINT PDF */}
              <button
                type="button"
                onClick={() => handlePrintSaleReceipt(receiptDetails)}
                className="w-full bg-[#1F2937] hover:bg-gray-700 text-gray-300 border border-gray-850 font-bold text-xs py-2 rounded-xl flex items-center justify-center gap-1.5 active:scale-95 transition-all"
              >
                <Printer size={13} /> Print Invoice (PDF) 🖨️
              </button>
            </div>

            {/* Instruction Toast if successfully copied */}
            {copySuccessNotification && (
              <div className="bg-emerald-500/10 border-2 border-emerald-500/30 text-emerald-300 p-3 rounded-xl text-[11px] leading-relaxed animate-fadeIn">
                <strong>💡 Quick Tip:</strong> {copySuccessNotification}
              </div>
            )}

            {/* ADVANCED CUSTOMIZATION OPTION (Hidden by default to keep clean) */}
            <div className="border-t border-[#202533] pt-3">
              <button
                type="button"
                onClick={() => setShowAdvancedText(!showAdvancedText)}
                className="text-[10px] text-gray-400 hover:text-white flex items-center gap-1 font-mono transition-all"
              >
                {showAdvancedText ? '▼ Hide Message Editor' : '▶ Edit WhatsApp Message Text (मेसेज बदलें)'}
              </button>
              
              {showAdvancedText && (
                <div className="space-y-1.5 mt-2 animate-fadeIn">
                  <textarea
                    value={customReceiptText}
                    onChange={(e) => setCustomReceiptText(e.target.value)}
                    rows={4}
                    className="w-full bg-[#0F1117] border border-[#202533] rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-[#5B8DEF] font-mono"
                    placeholder="Customize your receipt template before sending..."
                  />
                </div>
              )}
            </div>

            {/* SKIP/CLOSE BUTTON */}
            <div className="text-center pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowReceiptModal(false);
                  setReceiptDetails(null);
                  setSaleSuccessMessage(`Sale completed.`);
                  setTimeout(() => setSaleSuccessMessage(''), 3000);
                }}
                className="text-xs text-gray-500 hover:text-gray-300 underline font-medium transition-colors"
              >
                Close & Skip Window
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 🛡️ SHIVAJI TECH SOLUTIONS WARRANTY CLAIM RECEIPT POP-UP */}
      {showClaimReceiptModal && claimReceiptDetails && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-4">
          <div className="bg-[#171A24] border-2 border-amber-500/20 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl relative animate-fadeIn text-white">
            {/* Close */}
            <button 
              onClick={() => {
                setShowClaimReceiptModal(false);
                setClaimReceiptText('');
                setClaimReceiptDetails(null);
              }}
              className="absolute top-4 right-4 text-gray-400 hover:text-white transition-colors"
            >
              <X size={18} />
            </button>

            {/* Header */}
            <div className="text-center pb-2 border-b border-[#202533]">
              <h3 className="font-display font-extrabold text-white text-lg tracking-tight uppercase">Shivaji Mobile & Solutions</h3>
              <p className="text-xs text-amber-400 font-mono mt-1">🛡️ Warranty Exchange Successful</p>
            </div>

            {/* Quick Summary Box */}
            <div className="bg-[#0F1117] p-3.5 rounded-xl border border-[#202533] space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-gray-400">Customer Name (ग्राहक):</span>
                <span className="font-semibold text-white">{claimReceiptDetails.customerName || 'Walk-in Customer'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-400">Swapped Product (सामान):</span>
                <span className="font-semibold text-white truncate max-w-[180px]">{claimReceiptDetails.productName}</span>
              </div>
              <div className="flex justify-between text-amber-300">
                <span className="text-gray-400">Defect Reason (कारण):</span>
                <span className="font-semibold italic truncate max-w-[180px]">{claimReceiptDetails.reason}</span>
              </div>
              <div className="flex justify-between border-t border-gray-800 pt-2.5 text-sm font-extrabold text-emerald-400">
                <span>Swap Fee (बदलाव शुल्क):</span>
                <span className="font-mono text-[14px]">₹0 (Complimentary)</span>
              </div>
            </div>

            {/* Editable Phone Input Section inside the Modal */}
            <div className="space-y-1.5 bg-[#0F1117] p-3 rounded-xl border border-[#202533]">
              <label className="block text-[11px] font-semibold text-amber-400 font-mono uppercase tracking-wider">
                📱 Customer WhatsApp Number (मोबाइल नंबर)
              </label>
              <div className="flex">
                <span className="bg-[#171A24] border border-[#202533] border-r-0 rounded-l-xl px-3 py-2 text-xs text-gray-400 font-mono flex items-center">
                  +91
                </span>
                <input
                  type="tel"
                  placeholder="Enter 10 or 12-digit number"
                  value={modalPhone}
                  onChange={(e) => setModalPhone(e.target.value.replace(/\D/g, '').slice(0, 12))}
                  className="w-full bg-[#171A24] border border-[#202533] rounded-r-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500 font-mono"
                />
              </div>
              <p className="text-[10px] text-gray-500">You can edit the customer's phone number here before sending!</p>
            </div>

            {/* ACTION BUTTONS */}
            <div className="space-y-2.5 pt-1">
              {/* PRIMARY GREEN ACTION: WHATSAPP IMAGE */}
              <button
                type="button"
                disabled={isCopyingImage}
                onClick={() => handleCopyReceiptAndWhatsApp('claim-receipt-capture-area', modalPhone, claimReceiptText)}
                className="w-full bg-[#25D366] hover:bg-[#20ba5a] text-[#0F1117] font-extrabold text-xs py-3 rounded-xl flex items-center justify-center gap-2 active:scale-95 transition-all shadow-lg shadow-emerald-500/10 disabled:opacity-50"
              >
                {isCopyingImage ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-[#0F1117] border-t-transparent rounded-full animate-spin"></div>
                    <span>Generating Exchange Receipt...</span>
                  </>
                ) : (
                  <>
                    <span className="text-sm">📸</span>
                    <span>Send Photo Exchange Receipt on WhatsApp 🚀</span>
                  </>
                )}
              </button>

              {/* SECONDARY WHATSAPP TEXT ACTION */}
              <button
                type="button"
                onClick={() => {
                  const formattedPhone = formatWhatsAppPhone(modalPhone);
                  const waUrl = formattedPhone 
                    ? `https://api.whatsapp.com/send?phone=${formattedPhone}&text=${encodeURIComponent(claimReceiptText)}`
                    : `https://api.whatsapp.com/send?text=${encodeURIComponent(claimReceiptText)}`;
                  window.open(waUrl, '_blank');
                  
                  setShowClaimReceiptModal(false);
                  setClaimReceiptText('');
                  setClaimReceiptDetails(null);
                }}
                className="w-full bg-gray-800 hover:bg-gray-700 text-gray-200 font-semibold text-xs py-2 rounded-xl flex items-center justify-center gap-1.5 transition-colors border border-gray-700"
              >
                <span>💬 Send Text Receipt Only (मैसेज रसीद भेजें)</span>
              </button>

              {/* PRINT PDF */}
              <button
                type="button"
                onClick={() => handlePrintClaimReceipt(claimReceiptDetails)}
                className="w-full bg-[#1F2937] hover:bg-gray-700 text-gray-300 border border-gray-850 font-bold text-xs py-2 rounded-xl flex items-center justify-center gap-1.5 active:scale-95 transition-all"
              >
                <Printer size={13} /> Print Swap Receipt (PDF) 🖨️
              </button>
            </div>

            {/* Instruction Toast if successfully copied */}
            {copySuccessNotification && (
              <div className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 p-2.5 rounded-xl text-[11px] leading-snug animate-fadeIn">
                <strong>💡 Quick Tip:</strong> {copySuccessNotification}
              </div>
            )}

            {/* ADVANCED CUSTOMIZATION OPTION (Hidden by default to keep clean) */}
            <div className="border-t border-[#202533] pt-3">
              <button
                type="button"
                onClick={() => setShowAdvancedText(!showAdvancedText)}
                className="text-[10px] text-gray-400 hover:text-white flex items-center gap-1 font-mono transition-all"
              >
                {showAdvancedText ? '▼ Hide Message Editor' : '▶ Edit WhatsApp Message Text (मेसेज बदलें)'}
              </button>
              
              {showAdvancedText && (
                <div className="space-y-1.5 mt-2 animate-fadeIn">
                  <textarea
                    value={claimReceiptText}
                    onChange={(e) => setClaimReceiptText(e.target.value)}
                    rows={4}
                    className="w-full bg-[#0F1117] border border-[#202533] rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-[#5B8DEF] font-mono"
                    placeholder="Customize your warranty claim receipt before sending..."
                  />
                </div>
              )}
            </div>

            {/* SKIP/CLOSE BUTTON */}
            <div className="text-center pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowClaimReceiptModal(false);
                  setClaimReceiptText('');
                  setClaimReceiptDetails(null);
                }}
                className="text-xs text-gray-500 hover:text-gray-300 underline font-medium transition-colors"
              >
                Close & Skip Window
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* 📸 HIDDEN FULL-RES CAPTURE CANVAS WRAPPERS FOR PREMIUM PNG INVOICES */}
      {/* ==================================================================== */}
      {receiptDetails && (
        <div className="absolute top-0 left-0 -translate-x-full pointer-events-none" style={{ width: '400px', zIndex: -9999 }}>
          <div 
            id="sale-receipt-capture-area" 
            className="bg-white text-[#111827] p-8 space-y-6 font-sans border border-gray-100"
            style={{ width: '400px' }}
          >
            {/* Branding Header */}
            <div className="text-center pb-4 border-b-2 border-[#0B468C]">
              <h2 className="text-[17px] font-extrabold text-[#0B468C] tracking-tight leading-tight uppercase">
                SHIVAJI MOBILE & SOLUTIONS
              </h2>
              <p className="text-[10px] text-gray-500 font-medium tracking-wide mt-1">
                Mobile Sales, Repairing, Accessories & Tech Services
              </p>
              <p className="text-[9px] text-gray-400 mt-1">
                Main Bazaar, Shivaji Chowk | Contact: +91 98765 43210
              </p>
            </div>

            {/* Invoice Metadata Row */}
            <div className="grid grid-cols-2 gap-3 text-[10px] text-gray-500 bg-gray-50 p-3 rounded-lg border border-gray-100">
              <div>
                <span className="block font-bold uppercase text-gray-400 text-[8px] tracking-wider">Billed To:</span>
                <span className="text-gray-900 font-semibold text-[11px] block mt-0.5">{receiptDetails.customerName}</span>
                {receiptDetails.customerPhone && (
                  <span className="text-gray-500 font-mono mt-0.5 block">+91 {receiptDetails.customerPhone}</span>
                )}
              </div>
              <div className="text-right">
                <span className="block font-bold uppercase text-gray-400 text-[8px] tracking-wider">Invoice Details:</span>
                <span className="text-gray-900 font-mono font-bold block mt-0.5">#{receiptDetails.id.toUpperCase().slice(0, 8)}</span>
                <span className="text-gray-400 text-[9px] font-mono block mt-0.5">{receiptDetails.date}</span>
              </div>
            </div>

            {/* Dynamic Items Table */}
            <div>
              <table className="w-full text-[10px] text-left border-collapse">
                <thead>
                  <tr className="bg-[#0B468C] text-white uppercase text-[8px] font-bold tracking-wider">
                    <th className="py-2 px-3 text-left rounded-l-md">Item Description</th>
                    <th className="py-2 px-3 text-center w-12">Qty</th>
                    <th className="py-2 px-3 text-right w-20">Price (Rs)</th>
                    <th className="py-2 px-3 text-right rounded-r-md w-24">Total (Rs)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-gray-100">
                    <td className="py-3 px-3 font-semibold text-gray-800 text-[11px] leading-snug">
                      {receiptDetails.productName}
                    </td>
                    <td className="py-3 px-3 text-center text-gray-600 font-medium">{receiptDetails.quantity}</td>
                    <td className="py-3 px-3 text-right text-gray-600 font-mono">₹{receiptDetails.unitPrice}</td>
                    <td className="py-3 px-3 text-right text-gray-900 font-bold font-mono">₹{receiptDetails.totalPrice}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Summary Block */}
            <div className="flex justify-end pt-2">
              <div className="w-48 space-y-1.5 border-t border-gray-100 pt-3 text-[10px]">
                <div className="flex justify-between text-gray-500 font-medium">
                  <span>Subtotal:</span>
                  <span className="font-mono">₹{Math.round(receiptDetails.totalPrice / 1.18)}</span>
                </div>
                <div className="flex justify-between text-gray-500 font-medium">
                  <span>GST (18% Incl):</span>
                  <span className="font-mono">₹{receiptDetails.totalPrice - Math.round(receiptDetails.totalPrice / 1.18)}</span>
                </div>
                <div className="flex justify-between font-extrabold text-[#0B468C] text-[12px] border-t border-gray-200 pt-2">
                  <span>Grand Total:</span>
                  <span className="font-mono text-[13px]">₹{receiptDetails.totalPrice}</span>
                </div>
              </div>
            </div>

            {/* Scan To Pay Section */}
            <div className="border-t border-dashed border-gray-200 pt-4 text-center space-y-2">
              <p className="text-[9px] font-bold text-[#0B468C] uppercase tracking-wider">SCAN TO PAY (UPI)</p>
              <div className="inline-block p-1.5 bg-white border-2 border-gray-100 rounded-xl shadow-sm">
                <img 
                  src={`https://api.qrserver.com/v1/create-qr-code/?size=130x130&data=${encodeURIComponent(`upi://pay?pa=shivajimobile@okaxis&pn=Shivaji%20Mobile%20%26%20Tech%20Solutions&am=${receiptDetails.totalPrice}&cu=INR`)}`} 
                  alt="UPI QR Code" 
                  className="w-28 h-28 mx-auto animate-fadeIn"
                  referrerPolicy="no-referrer"
                />
              </div>
              <p className="text-[8px] text-gray-500 font-mono tracking-wide">UPI ID: <span className="font-bold text-gray-800">shivajimobile@okaxis</span></p>
            </div>

            {/* Professional Footer */}
            <div className="border-t border-gray-100 pt-4 text-center space-y-1 text-gray-400 text-[8px]">
              <p className="text-gray-500 font-semibold uppercase tracking-wider">Thank you for your business!</p>
              <p>Goods once sold cannot be returned. Only warranty exchanges available.</p>
              <p className="text-gray-400">Shivaji Mobile & Solutions</p>
            </div>
          </div>
        </div>
      )}

      {claimReceiptDetails && (
        <div className="absolute top-0 left-0 -translate-x-full pointer-events-none" style={{ width: '400px', zIndex: -9999 }}>
          <div 
            id="claim-receipt-capture-area" 
            className="bg-white text-[#111827] p-8 space-y-6 font-sans border border-gray-100"
            style={{ width: '400px' }}
          >
            {/* Branding Header */}
            <div className="text-center pb-4 border-b-2 border-amber-500">
              <h2 className="text-[17px] font-extrabold text-[#0B468C] tracking-tight leading-tight uppercase">
                SHIVAJI MOBILE & SOLUTIONS
              </h2>
              <p className="text-[10px] text-gray-500 font-medium tracking-wide mt-1">
                Mobile Sales, Repairing, Accessories & Tech Services
              </p>
              <p className="text-[9px] text-gray-400 mt-1">
                Main Bazaar, Shivaji Chowk | Contact: +91 98765 43210
              </p>
            </div>

            {/* Swap Details Metadata */}
            <div className="grid grid-cols-2 gap-3 text-[10px] text-gray-500 bg-amber-50/50 p-3 rounded-lg border border-amber-100">
              <div>
                <span className="block font-bold uppercase text-amber-600 text-[8px] tracking-wider">Customer Name:</span>
                <span className="text-gray-900 font-semibold text-[11px] block mt-0.5">{claimReceiptDetails.customerName}</span>
                {claimReceiptDetails.customerPhone && (
                  <span className="text-gray-500 font-mono mt-0.5 block">+91 {claimReceiptDetails.customerPhone}</span>
                )}
              </div>
              <div className="text-right">
                <span className="block font-bold uppercase text-amber-600 text-[8px] tracking-wider">Swap Record:</span>
                <span className="text-gray-900 font-mono font-bold block mt-0.5">WARRANTY EXCHANGE</span>
                <span className="text-gray-400 text-[9px] font-mono block mt-0.5">{claimReceiptDetails.date}</span>
              </div>
            </div>

            {/* Replacement Table */}
            <div>
              <table className="w-full text-[10px] text-left border-collapse">
                <thead>
                  <tr className="bg-amber-500 text-white uppercase text-[8px] font-bold tracking-wider">
                    <th className="py-2 px-3 text-left rounded-l-md">Defective Replacement Product</th>
                    <th className="py-2 px-3 text-center w-12">Qty</th>
                    <th className="py-2 px-3 text-right rounded-r-md w-24">Swap Fee (Rs)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-gray-100">
                    <td className="py-3 px-3 leading-snug">
                      <span className="font-semibold text-gray-800 text-[11px]">{claimReceiptDetails.productName}</span>
                      <span className="block text-[8px] text-red-500 mt-1">Reason: {claimReceiptDetails.reason}</span>
                    </td>
                    <td className="py-3 px-3 text-center text-gray-600 font-medium">1 Unit</td>
                    <td className="py-3 px-3 text-right text-emerald-600 font-bold font-mono">₹0 (FREE)</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Warranty Alert Box */}
            <div className="bg-emerald-50 text-emerald-800 p-3.5 rounded-xl text-[9px] border-l-4 border-emerald-500 leading-relaxed">
              🛡️ <strong>Replacement Confirmed:</strong> Defective item successfully checked and swapped with a fresh retail unit. The shop's remaining hardware warranty terms apply to this newly issued product.
            </div>

            {/* Footer */}
            <div className="border-t border-gray-100 pt-4 text-center space-y-1 text-gray-400 text-[8px]">
              <p className="text-gray-500 font-semibold uppercase tracking-wider">Thank you for your loyalty!</p>
              <p>Your satisfaction is our primary concern. Visit again for quality mobile products.</p>
              <p className="text-gray-400">Shivaji Mobile & Solutions</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
