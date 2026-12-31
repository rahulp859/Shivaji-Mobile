import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Product,
  Category,
  MOBILE_BRANDS,
  GLASS_TYPES,
  WARRANTY_OPTIONS,
  formatWarrantyDuration,
  FolderVariant,
  Transaction
} from '../types';
import { CategoryIcon } from './CategoryIcon';
import { CategoryManagerModal } from './CategoryManagerModal';
import { SubTagManagerModal } from './SubTagManagerModal';
import { 
  Search, 
  Plus, 
  Edit3, 
  Trash2, 
  AlertTriangle, 
  CheckCircle, 
  X, 
  PlusCircle, 
  Info,
  Layers,
  Sparkles,
  Zap,
  Cable,
  Headphones,
  Smartphone,
  ChevronDown,
  ChevronUp,
  Database,
  ScanBarcode,
  Shield,
  ShieldCheck,
  Tag,
  ExternalLink,
  Box,
  FileSpreadsheet,
  CloudUpload,
  CloudDownload,
  Loader2
} from 'lucide-react';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { OcrLensButton } from './OcrLensButton';
import { useAppDialog, openSafeUrl } from './AppDialogProvider';
import {
  getOpenableInventorySheetUrl,
  ImportedSheetProduct,
  pullInventoryFromGoogleSheet,
  syncInventoryToGoogleSheet
} from '../services/sheetBackupSync';
import {
  splitModelTokens,
  findMatchingUniversalModel,
  appendModelsToText
} from '../utils/boxOcr';
import { useModalBackHandler } from '../hooks/useModalBackHandler';

interface InventoryViewProps {
  isAdmin?: boolean;
  products: Product[];
  categories: Category[];
  addProduct: (product: Omit<Product, 'id' | 'lastUpdated'>) => Product;
  updateProduct: (id: string, updatedFields: Partial<Product>) => void;
  deleteProduct: (id: string) => void;
  upsertProductsFromSheet?: (
    items: ImportedSheetProduct[]
  ) => Promise<{ createdCount: number; updatedCount: number; totalProcessed: number }>;
  addNewCategory: (
    name: string,
    icon: string,
    gradientFrom: string,
    gradientTo: string,
    onCloudError?: (errorMessage: string) => void,
    options?: { subTags?: string[]; isServiceOnly?: boolean }
  ) => Promise<{ category: Category; cloudSynced: boolean; queuedOffline: boolean; cloudError?: string } | null>;
  updateCategory?: (
    key: string,
    updatedFields: Partial<Category>,
    onCloudError?: (errorMessage: string) => void
  ) => Promise<{ cloudSynced: boolean; queuedOffline: boolean; cloudError?: string }>;
  deleteCategory?: (key: string, moveTargetKey?: string) => void;
  addCategorySubTag?: (categoryKey: string, tag: string) => Promise<boolean>;
  renameCategorySubTag?: (categoryKey: string, oldTag: string, newTag: string) => Promise<number>;
  deleteCategorySubTag?: (categoryKey: string, tag: string) => Promise<number>;
  onOpenFrpRegister?: (openNewEntryForm?: boolean) => void;
  addTransaction: (tx: Omit<Transaction, 'id'> & { date?: string; skipProductQuantityUpdate?: boolean }) => Transaction;
  selectedProductForEdit?: Product | null;
  clearSelectedProductForEdit?: () => void;
}

const FOLDER_BRAND_SUGGESTIONS = ['Moxey', 'Bazwad', 'ST', 'Diamond', 'KDM'];

const createEmptyBrandRow = (): FolderVariant => ({
  quality: '',
  color: '',
  costPrice: 0,
  sellingPrice: 0,
  stock: 0
});

const NATIVE_ICONS = [
  { name: 'Shield', label: 'Tempered Glass Shield' },
  { name: 'Zap', label: 'Charger Zap' },
  { name: 'Cable', label: 'Cable Wired' },
  { name: 'Headphones', label: 'Headphones/Audio' },
  { name: 'Smartphone', label: 'Phone Cover' },
  { name: 'Layers', label: 'Other Pile' },
  { name: 'Tablet', label: 'Tablet Guard' },
  { name: 'Battery', label: 'Power Battery' },
  { name: 'Speaker', label: 'Acoustics' },
  { name: 'Bluetooth', label: 'Bluetooth Device' },
  { name: 'Sparkles', label: 'Premium Glass' }
];

const PRESET_GRADIENTS = [
  { from: '#F59E0B', to: '#EF4444', label: 'Sunset Fire' },
  { from: '#3B82F6', to: '#06B6D4', label: 'Neon Cyber' },
  { from: '#A855F7', to: '#EC4899', label: 'Cosmic Magenta' },
  { from: '#10B981', to: '#14B8A6', label: 'Teal Aurora' },
  { from: '#6366F1', to: '#8B5CF6', label: 'Neon Indigo' },
  { from: '#EF4444', to: '#7F1D1D', label: 'Crimson Hazard' },
  { from: '#10B981', to: '#047857', label: 'Forest Mint' }
];

const COMMON_COMBOS = [
  {
    brand: "Samsung",
    primaryModel: "A15",
    compatibleModels: ["M15", "F15", "A15 5G"],
    comboName: "Samsung A15 / M15 / F15 Combo"
  },
  {
    brand: "Samsung",
    primaryModel: "M12",
    compatibleModels: ["F12", "A12", "M127"],
    comboName: "Samsung M12 / F12 / A12 Combo"
  },
  {
    brand: "Realme",
    primaryModel: "Realme 5",
    compatibleModels: ["Realme 5s", "Realme 5i", "Realme C3", "Oppo A8", "Oppo A31 (2020)", "Narzo 10A", "Narzo 20A"],
    comboName: "Realme 5 / 5i / 5s / C3 Universal Combo"
  },
  {
    brand: "Oppo",
    primaryModel: "Oppo A12",
    compatibleModels: ["Oppo A5s", "Oppo A7", "Realme C2", "Oppo A11k"],
    comboName: "Oppo A12 / A5s / A7 / Realme C2 Combo"
  },
  {
    brand: "Xiaomi",
    primaryModel: "Redmi 8",
    compatibleModels: ["Redmi 8A", "Redmi 8A Dual"],
    comboName: "Redmi 8 / Redmi 8A / Redmi 8A Dual Combo"
  },
  {
    brand: "Vivo",
    primaryModel: "Vivo Y11",
    compatibleModels: ["Vivo Y12", "Vivo Y15", "Vivo Y17", "Vivo Y12i", "Vivo U10"],
    comboName: "Vivo Y11 / Y12 / Y15 / Y17 Universal Combo"
  },
  {
    brand: "Xiaomi",
    primaryModel: "Redmi 9",
    compatibleModels: ["Redmi 9 Prime", "Poco M2"],
    comboName: "Redmi 9 / Redmi 9 Prime / Poco M2 Combo"
  },
  {
    brand: "Poco",
    primaryModel: "Poco M3",
    compatibleModels: ["Redmi 9 Power", "Redmi Note 9 4G"],
    comboName: "Poco M3 / Redmi 9 Power / Note 9 4G Combo"
  },
  {
    brand: "Realme",
    primaryModel: "Realme C11",
    compatibleModels: ["Realme C12", "Realme C15", "Realme Narzo 20", "Realme C11 (2021)"],
    comboName: "Realme C11 / C12 / C15 Universal Combo"
  },
  {
    brand: "Oppo",
    primaryModel: "Oppo A53 (2020)",
    compatibleModels: ["Realme 7i", "Oppo A32", "Oppo A33 (2020)"],
    comboName: "Oppo A53 / Realme 7i Combo"
  },
  {
    brand: "Samsung",
    primaryModel: "A30",
    compatibleModels: ["A50", "A50s", "M30", "A30s"],
    comboName: "Samsung A30 / A50 / A50s / M30 Combo"
  },
  {
    brand: "Infinix",
    primaryModel: "Hot 9",
    compatibleModels: ["Hot 9 Pro", "Smart 5", "Hot 10 Play"],
    comboName: "Infinix Hot 9 / Hot 9 Pro / Smart 5 Combo"
  }
];

export const InventoryView: React.FC<InventoryViewProps> = ({
  isAdmin = false,
  products,
  categories,
  addProduct,
  updateProduct,
  deleteProduct,
  upsertProductsFromSheet,
  addNewCategory,
  updateCategory,
  deleteCategory,
  addCategorySubTag,
  renameCategorySubTag,
  deleteCategorySubTag,
  onOpenFrpRegister,
  addTransaction,
  selectedProductForEdit,
  clearSelectedProductForEdit
}) => {
  const { notify, confirmAction } = useAppDialog();
  const canManage = isAdmin;

  // 2-Way Google Sheets Multi-Tab Inventory Sync state
  const [isSyncingToSheet, setIsSyncingToSheet] = useState(false);
  const [isImportingFromSheet, setIsImportingFromSheet] = useState(false);
  const [stockSheetUrl, setStockSheetUrl] = useState<string>(() => getOpenableInventorySheetUrl().url);

  const handleSyncInventoryToSheet = async () => {
    if (isSyncingToSheet || isImportingFromSheet) return;
    setIsSyncingToSheet(true);
    try {
      const result = await syncInventoryToGoogleSheet(products, categories);
      if (result.sheetUrl) {
        setStockSheetUrl(result.sheetUrl);
      }
      notify(result.message, result.ok ? 'success' : 'error');
    } catch (err: any) {
      notify(err?.message || 'Failed to sync inventory to Google Sheet.', 'error');
    } finally {
      setIsSyncingToSheet(false);
    }
  };

  const handleImportInventoryFromSheet = async () => {
    if (isImportingFromSheet || isSyncingToSheet) return;
    setIsImportingFromSheet(true);
    try {
      const result = await pullInventoryFromGoogleSheet(categories);
      if (result.sheetUrl) {
        setStockSheetUrl(result.sheetUrl);
      }
      if (!result.ok) {
        notify(result.message, 'error');
        return;
      }
      if (result.products.length === 0) {
        notify(result.message || 'No inventory rows found in Google Sheet.', 'warning');
        return;
      }
      if (!upsertProductsFromSheet) {
        notify('Import handler is unavailable right now.', 'error');
        return;
      }
      const summary = await upsertProductsFromSheet(result.products);
      notify(
        `Imported from Google Sheet! ${summary.createdCount} added, ${summary.updatedCount} updated.`,
        'success'
      );
    } catch (err: any) {
      notify(err?.message || 'Failed to import inventory from Google Sheet.', 'error');
    } finally {
      setIsImportingFromSheet(false);
    }
  };

  const cleanNumberInput = (val: string) => {
    if (val.length > 1 && val.startsWith('0') && !val.startsWith('0.')) {
      return val.replace(/^0+/, '');
    }
    return val;
  };

  // --- SEARCH AND CHIPS FILTERS ---
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedCategoryKey, setSelectedCategoryKey] = useState<string>('all');
  const [selectedSubTag, setSelectedSubTag] = useState<string>('all');
  const [subTagManagerCatKey, setSubTagManagerCatKey] = useState<string | null>(null);

  useEffect(() => {
    setSelectedSubTag('all');
  }, [selectedCategoryKey]);

  // --- ADD / EDIT PRODUCT FORM STATE ---
  const [isFormOpen, setIsFormOpen] = useState<boolean>(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  
  const [prodName, setProdName] = useState<string>('');
  const [prodSku, setProdSku] = useState<string>('');
  const [prodCategory, setProdCategory] = useState<string>('charger');
  const [prodSubTag, setProdSubTag] = useState<string>('');
  const [quickNewSubTag, setQuickNewSubTag] = useState<string>('');
  const [isQuickAddTagOpen, setIsQuickAddTagOpen] = useState<boolean>(false);
  const [prodQuantity, setProdQuantity] = useState<string>('10');
  const [prodCost, setProdCost] = useState<string>('100');
  const [prodMinPrice, setProdMinPrice] = useState<string>(''); // string to support blank
  const [prodRecPrice, setProdRecPrice] = useState<string>('199');
  const [prodWarranty, setProdWarranty] = useState<string>('0'); // in months ('0' = No Warranty)
  
  // Folder specific states
  const [isFolder, setIsFolder] = useState<boolean>(false);
  const [prodBrand, setProdBrand] = useState<string>(MOBILE_BRANDS[0]);
  const [prodPrimaryModel, setProdPrimaryModel] = useState<string>('');
  const [prodCompatibility, setProdCompatibility] = useState<string>('');
  const [prodVariants, setProdVariants] = useState<FolderVariant[]>([]);
  const [editingBrandIdx, setEditingBrandIdx] = useState<number | null>(null);

  // Universal Fitting / Tempered Glass & Rack states
  const [prodBoxCode, setProdBoxCode] = useState<string>('');
  const [prodGlassType, setProdGlassType] = useState<string>('');
  const [prodCompatibleModels, setProdCompatibleModels] = useState<string>('');
  const [expandedCompatIds, setExpandedCompatIds] = useState<Record<string, boolean>>({});

  const [statusMessage, setStatusMessage] = useState<string>('');
  const formDrawerRef = useRef<HTMLDivElement | null>(null);

  const parseCompatibleModelsList = (rawText?: string, compatArr?: string[]): string[] => {
    return splitModelTokens(rawText, compatArr);
  };

  const isUniversalFittingCategory = (catKey: string): boolean => {
    const norm = (catKey || '').toLowerCase();
    if (norm === 'tempered_glass' || norm === 'folder' || norm === 'cover') return true;
    const cat = categories.find((c) => c.key === catKey);
    const catName = (cat?.name || '').toLowerCase();
    return catName.includes('tempered') || catName.includes('glass');
  };

  const escapeRegExp = (str: string) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  const syncFolderDisplayName = (
    currentName: string,
    oldBrand: string,
    newBrand: string,
    oldModel: string,
    newModel: string
  ) => {
    const trimmed = currentName.trim();
    const fallbackName = `${newBrand} ${newModel} Combo`.replace(/\s+/g, ' ').trim();
    if (!trimmed) return fallbackName;

    let updated = trimmed;
    if (oldBrand && newBrand && oldBrand.toLowerCase() !== newBrand.toLowerCase()) {
      const brandRegex = new RegExp(`\\b${escapeRegExp(oldBrand)}\\b`, 'gi');
      if (brandRegex.test(updated)) {
        updated = updated.replace(brandRegex, newBrand);
      } else if (
        updated.toLowerCase() === `${oldBrand} ${oldModel} combo`.replace(/\s+/g, ' ').trim().toLowerCase() ||
        updated.toLowerCase() === `${oldModel} combo`.trim().toLowerCase()
      ) {
        updated = fallbackName;
      }
    }

    if (oldModel.trim() !== newModel.trim()) {
      const oldTrim = oldModel.trim();
      const newTrim = newModel.trim();
      const defaultOld = `${newBrand} ${oldTrim} Combo`.replace(/\s+/g, ' ').trim().toLowerCase();
      if (updated.toLowerCase() === defaultOld) {
        updated = fallbackName;
      } else if (oldTrim.length >= 2 && newTrim) {
        const modelRegex = new RegExp(escapeRegExp(oldTrim), 'i');
        if (modelRegex.test(updated)) {
          updated = updated.replace(modelRegex, newTrim);
        }
      }
    }

    return updated.replace(/\s+/g, ' ').trim();
  };

  const scrollFormIntoView = () => {
    setTimeout(() => {
      formDrawerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  // --- RESTOCK FORM STATE ---
  const [isRestockOpen, setIsRestockOpen] = useState<boolean>(false);
  const [restockProduct, setRestockProduct] = useState<Product | null>(null);
  const [restockQty, setRestockQty] = useState<string>('10');
  const [restockPrice, setRestockPrice] = useState<string>('150');
  const [restockDate, setRestockDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [restockNotes, setRestockNotes] = useState<string>('');
  const [restockVariantIndex, setRestockVariantIndex] = useState<number>(0);
  
  // Custom new variant sub-states
  const [restockNewQualityName, setRestockNewQualityName] = useState<string>('');
  const [restockNewColorName, setRestockNewColorName] = useState<string>('Black');
  const [restockNewSellingPrice, setRestockNewSellingPrice] = useState<string>('');

  // --- UNIVERSAL COMBO COMPATIBILITY MATCHING LOGIC ---
  const [comboSearchQuery, setComboSearchQuery] = useState<string>('');
  const [isComboMatcherOpen, setIsComboMatcherOpen] = useState<boolean>(false);
  const [scannerTarget, setScannerTarget] = useState<null | 'search' | 'sku'>(null);

  const matchedCombos = useMemo(() => {
    if (!comboSearchQuery.trim()) return [];
    const query = comboSearchQuery.toLowerCase().trim();

    const results: Array<{
      brand: string;
      primaryModel: string;
      compatibleModels: string[];
      comboName: string;
      isCustom: boolean;
      existingProduct?: Product;
    }> = [];

    // Search in preloaded COMMON_COMBOS
    COMMON_COMBOS.forEach((cc) => {
      const brandMatch = cc.brand.toLowerCase().includes(query);
      const modelMatch = cc.primaryModel.toLowerCase().includes(query);
      const compatMatch = !!findMatchingUniversalModel(query, undefined, cc.compatibleModels);
      const comboNameMatch = cc.comboName.toLowerCase().includes(query);

      if (brandMatch || modelMatch || compatMatch || comboNameMatch) {
        // Look for existing product in products
        const existing = products.find(p => 
          p.isFolder && 
          p.brand?.toLowerCase() === cc.brand.toLowerCase() &&
          (p.primaryModel?.toLowerCase().includes(cc.primaryModel.toLowerCase()) || 
           !!findMatchingUniversalModel(cc.primaryModel, p.compatibleModels, p.compatibility))
        );

        results.push({
          ...cc,
          isCustom: false,
          existingProduct: existing
        });
      }
    });

    // Also search custom folder, tempered glass & universal-model products in active stock
    products.forEach((p) => {
      const hasUniversalModels = !!(p.compatibleModels || (p.compatibility && p.compatibility.length > 0));
      if (p.isFolder || hasUniversalModels) {
        const brandMatch = p.brand?.toLowerCase().includes(query);
        const modelMatch = p.primaryModel?.toLowerCase().includes(query);
        const compatMatch = !!findMatchingUniversalModel(query, p.compatibleModels, p.compatibility);
        const boxMatch = p.boxCode?.toLowerCase().includes(query);
        const nameMatch = p.name.toLowerCase().includes(query);

        if (brandMatch || modelMatch || compatMatch || boxMatch || nameMatch) {
          const duplicate = results.some(r => r.existingProduct?.id === p.id);
          if (!duplicate) {
            const parsedModels = splitModelTokens(p.compatibleModels, p.compatibility);
            results.push({
              brand: p.brand || (p.boxCode ? `BOX ${p.boxCode}` : p.categoryKey.toUpperCase()),
              primaryModel: p.primaryModel || parsedModels[0] || p.name,
              compatibleModels: parsedModels,
              comboName: p.name,
              isCustom: true,
              existingProduct: p
            });
          }
        }
      }
    });

    return results;
  }, [comboSearchQuery, products]);

  const handleAddComboToInventory = (brand: string, primaryModel: string, comboName: string, compatModels: string[]) => {
    setEditingId(null);
    setProdName(comboName);
    setProdSku(`SKU-${Math.random().toString(36).substring(2, 7).toUpperCase()}`);
    setProdCategory('folder');
    setProdQuantity('0');
    setProdCost('800');
    setProdMinPrice('');
    setProdRecPrice('1500');
    setProdWarranty('3'); // 3 Months default standard warranty for combos
    setIsFolder(true);
    setProdBrand(brand);
    setProdPrimaryModel(primaryModel);
    setProdCompatibility(compatModels.join(', '));
    setProdBoxCode('');
    setProdGlassType('');
    setProdCompatibleModels(compatModels.join(', '));
    // Start with a single clean brand row ready for quick entry
    setProdVariants([createEmptyBrandRow()]);
    setEditingBrandIdx(0);
    setIsFormOpen(true);
    setIsRestockOpen(false);
    setIsCategoryManagerOpen(false);
    scrollFormIntoView();
    if (clearSelectedProductForEdit) clearSelectedProductForEdit();
    setStatusMessage(`🔧 Loaded specs for "${comboName}"! Add your folder brands & stock below.`);
    setTimeout(() => setStatusMessage(''), 5000);
  };

  // --- NEW CATEGORY FORM STATE ---
  const [isCatFormOpen, setIsCatFormOpen] = useState<boolean>(false);
  const [catName, setCatName] = useState<string>('');
  const [catIcon, setCatIcon] = useState<string>('Sparkles');
  const [selectedGradientIdx, setSelectedGradientIdx] = useState<number>(4);
  const [isCategoryManagerOpen, setIsCategoryManagerOpen] = useState<boolean>(false);
  const [editingCategoryKey, setEditingCategoryKey] = useState<string | null>(null);
  const [isSavingCategory, setIsSavingCategory] = useState<boolean>(false);

  // Synchronize when App commands an edit (e.g. from Dashboard view restock alert)
  useEffect(() => {
    if (selectedProductForEdit) {
      setEditingId(selectedProductForEdit.id);
      setProdName(selectedProductForEdit.name);
      setProdSku(selectedProductForEdit.sku);
      setProdCategory(selectedProductForEdit.categoryKey);
      setProdSubTag(selectedProductForEdit.subTag || '');
      setIsQuickAddTagOpen(false);
      setQuickNewSubTag('');
      setProdQuantity(selectedProductForEdit.quantity.toString());
      setProdCost(selectedProductForEdit.purchaseCost.toString());
      setProdMinPrice(selectedProductForEdit.minSellPrice !== null ? selectedProductForEdit.minSellPrice.toString() : '');
      setProdRecPrice(selectedProductForEdit.recommendedSellPrice.toString());
      setProdWarranty(
        selectedProductForEdit.warrantyMonths !== undefined && selectedProductForEdit.warrantyMonths > 0
          ? selectedProductForEdit.warrantyMonths.toString()
          : '0'
      );
      const folderMode = Boolean(selectedProductForEdit.isFolder || selectedProductForEdit.categoryKey === 'folder');
      setIsFolder(folderMode);
      setProdBrand(selectedProductForEdit.brand || MOBILE_BRANDS[0]);
      setProdPrimaryModel(selectedProductForEdit.primaryModel || '');
      const mergedModelsText = selectedProductForEdit.compatibleModels || selectedProductForEdit.compatibility?.join(', ') || '';
      setProdCompatibility(mergedModelsText);
      setProdCompatibleModels(mergedModelsText);
      setProdBoxCode(selectedProductForEdit.boxCode || '');
      setProdGlassType(selectedProductForEdit.glassType || '');
      const existingVariants = (selectedProductForEdit.variants || []).map((v) => ({ ...v }));
      if (folderMode && existingVariants.length === 0) {
        setProdVariants([
          {
            quality: 'Standard',
            color: '',
            costPrice: selectedProductForEdit.purchaseCost || 0,
            sellingPrice: selectedProductForEdit.recommendedSellPrice || 0,
            stock: selectedProductForEdit.quantity || 0
          }
        ]);
        setEditingBrandIdx(0);
      } else {
        setProdVariants(existingVariants);
        setEditingBrandIdx(null);
      }
      setIsFormOpen(true);
      setIsRestockOpen(false);
      scrollFormIntoView();
    }
  }, [selectedProductForEdit]);

  // Open Add Form cleanly
  const openAddForm = () => {
    const initialCat =
      selectedCategoryKey !== 'all'
        ? selectedCategoryKey
        : (categories[0]?.key || 'charger');
    const startAsFolder = initialCat === 'folder';
    const isTempered = initialCat === 'tempered_glass';

    setEditingId(null);
    setProdName('');
    setProdSku(`SKU-${Math.random().toString(36).substring(2, 7).toUpperCase()}`);
    setProdCategory(initialCat);
    setProdSubTag(selectedSubTag !== 'all' ? selectedSubTag : '');
    setIsQuickAddTagOpen(false);
    setQuickNewSubTag('');
    setProdQuantity(isTempered ? '20' : '10');
    setProdCost(isTempered ? '25' : '150');
    setProdMinPrice('');
    setProdRecPrice(isTempered ? '100' : '299');
    setProdWarranty('0');
    setIsFolder(startAsFolder);
    setProdBrand(MOBILE_BRANDS[0]);
    setProdPrimaryModel('');
    setProdCompatibility('');
    setProdBoxCode('');
    setProdGlassType(isTempered ? GLASS_TYPES[0] : '');
    setProdCompatibleModels('');
    setProdVariants(startAsFolder ? [createEmptyBrandRow()] : []);
    setEditingBrandIdx(startAsFolder ? 0 : null);
    setIsFormOpen(true);
    scrollFormIntoView();
    if (clearSelectedProductForEdit) clearSelectedProductForEdit();
  };

  const handleCloseForm = () => {
    setIsFormOpen(false);
    setEditingId(null);
    setEditingBrandIdx(null);
    setProdSubTag('');
    setIsQuickAddTagOpen(false);
    setQuickNewSubTag('');
    setProdWarranty('0');
    if (clearSelectedProductForEdit) clearSelectedProductForEdit();
  };

  useModalBackHandler(isFormOpen, handleCloseForm, 'inventory-item-edit');
  useModalBackHandler(Boolean(restockProduct), () => setRestockProduct(null), 'inventory-restock');

  const handleOpenRestock = (p: Product) => {
    setRestockProduct(p);
    setRestockQty('10');
    setRestockDate(new Date().toISOString().split('T')[0]);
    setRestockNotes('');
    
    const isFolderRestock = Boolean(p.isFolder || p.categoryKey === 'folder');
    if (isFolderRestock && p.variants && p.variants.length > 0) {
      setRestockVariantIndex(0);
      setRestockPrice(p.variants[0].costPrice.toString());
      setRestockNewSellingPrice(p.variants[0].sellingPrice.toString());
    } else if (isFolderRestock) {
      setRestockVariantIndex(-1);
      setRestockPrice(p.purchaseCost.toString());
      setRestockNewSellingPrice(p.recommendedSellPrice.toString());
    } else {
      setRestockVariantIndex(0);
      setRestockPrice(p.purchaseCost.toString());
      setRestockNewSellingPrice(p.recommendedSellPrice.toString());
    }
    
    setRestockNewQualityName('');
    setRestockNewColorName('');
    setIsRestockOpen(true);
    setIsFormOpen(false); // Close edit drawer if open
  };

  const handleSaveRestock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!restockProduct) return;

    const qty = parseInt(restockQty) || 0;
    const price = parseFloat(restockPrice) || 0;
    const dateVal = restockDate || new Date().toISOString().split('T')[0];
    
    // Form timestamp with current local hours/minutes so order is correct in chronological ledger
    const now = new Date();
    const isoDateString = new Date(`${dateVal}T${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`).toISOString();

    if (qty <= 0) {
      notify("Please enter a valid quantity greater than 0", "warning");
      return;
    }

    let updatedVariants = restockProduct.variants ? [...restockProduct.variants] : [];
    let updatedCost = price;
    let updatedRecPrice = restockProduct.recommendedSellPrice;
    let updatedQty = restockProduct.quantity + qty;
    let variantDetailsText = "";

    const isRestockFolder = Boolean(restockProduct.isFolder || restockProduct.categoryKey === 'folder');

    if (isRestockFolder) {
      if (restockVariantIndex === -1 || updatedVariants.length === 0) {
        // Adding a new brand
        const newVar: FolderVariant = {
          quality: restockNewQualityName.trim() || 'Standard',
          color: restockNewColorName.trim(),
          costPrice: price,
          sellingPrice: parseFloat(restockNewSellingPrice) || (price * 1.5),
          stock: qty
        };
        updatedVariants.push(newVar);
        variantDetailsText = ` (${newVar.quality}${newVar.color ? ` - ${newVar.color}` : ''})`;
      } else {
        // Updating an existing brand
        const targetVar = { ...updatedVariants[restockVariantIndex] };
        targetVar.stock += qty;
        targetVar.costPrice = price; // Update cost price to latest purchase
        if (parseFloat(restockNewSellingPrice)) {
          targetVar.sellingPrice = parseFloat(restockNewSellingPrice);
        }
        updatedVariants[restockVariantIndex] = targetVar;
        variantDetailsText = ` (${targetVar.quality}${targetVar.color ? ` - ${targetVar.color}` : ''})`;
      }

      // Recompute main stats from brands
      updatedQty = updatedVariants.reduce((sum, v) => sum + v.stock, 0);
      updatedCost = Math.min(...updatedVariants.map(v => v.costPrice));
      updatedRecPrice = Math.max(...updatedVariants.map(v => v.sellingPrice));
    } else {
      if (parseFloat(restockNewSellingPrice)) {
        updatedRecPrice = parseFloat(restockNewSellingPrice);
      }
    }

    // 1. Update product state
    updateProduct(restockProduct.id, {
      quantity: updatedQty,
      purchaseCost: updatedCost,
      recommendedSellPrice: updatedRecPrice,
      isFolder: isRestockFolder ? true : restockProduct.isFolder,
      variants: isRestockFolder ? updatedVariants : undefined
    });

    // 2. Log transaction (Skip automatic stock increment because we manually set it to precise value!)
    addTransaction({
      type: 'procurement',
      productId: restockProduct.id,
      productName: restockProduct.name + variantDetailsText,
      categoryKey: restockProduct.categoryKey,
      quantity: qty,
      unitPrice: price,
      date: isoDateString,
      notes: restockNotes.trim() || `Restock batch refill` + variantDetailsText,
      skipProductQuantityUpdate: true // MUST set this to true so quantity isn't double-added!
    });

    setIsRestockOpen(false);
    setRestockProduct(null);
    setStatusMessage(`✅ Restocked ${qty} units for "${restockProduct.name}" successfully! Ledger logged.`);
    setTimeout(() => setStatusMessage(''), 4000);
  };

  // --- FORM SUBMISSIONS ---
  const handleSaveProduct = (e: React.FormEvent) => {
    e.preventDefault();

    let finalName = prodName.trim();
    if (isFolder) {
      finalName = finalName || `${prodBrand} ${prodPrimaryModel} Combo`.replace(/\s+/g, ' ').trim();
    }

    if (!finalName) {
      notify('Please enter a product or folder name.', 'warning');
      return;
    }

    const finalSku = prodSku.trim() || `SKU-${Math.random().toString(36).substring(2, 7).toUpperCase()}`;

    const parsedQty = parseInt(prodQuantity) || 0;
    const parsedCost = parseFloat(prodCost) || 0;
    const minPriceValue = prodMinPrice.trim() !== '' ? parseFloat(prodMinPrice) : null;
    const parsedRecPrice = parseFloat(prodRecPrice) || 0;
    const parsedWarranty = prodWarranty.trim() !== '' ? (parseFloat(prodWarranty) || 0) : 0;

    const effectiveCategoryKey = isFolder ? 'folder' : prodCategory;
    const showUniversalFields = isUniversalFittingCategory(effectiveCategoryKey);
    const parsedCompatibleModels = parseCompatibleModelsList(
      prodCompatibleModels.trim() ? prodCompatibleModels : prodCompatibility
    );
    const cleanBoxCode = showUniversalFields && prodBoxCode.trim() ? prodBoxCode.trim().toUpperCase().slice(0, 40) : undefined;
    const cleanGlassType = showUniversalFields && prodGlassType.trim() ? prodGlassType.trim().slice(0, 80) : undefined;
    const cleanCompatibleModelsStr =
      showUniversalFields && parsedCompatibleModels.length > 0
        ? parsedCompatibleModels.join(', ').slice(0, 2000)
        : undefined;

    const nonEmptyVariants = prodVariants.filter(
      (v) =>
        v.quality.trim() !== '' ||
        (Number(v.costPrice) || 0) > 0 ||
        (Number(v.sellingPrice) || 0) > 0 ||
        (Number(v.stock) || 0) > 0
    );

    const cleanVariants: FolderVariant[] = nonEmptyVariants.map((v) => ({
      quality: v.quality.trim() || 'Standard',
      color: (v.color || '').trim(),
      costPrice: Math.max(0, Number(v.costPrice) || 0),
      sellingPrice: Math.max(0, Number(v.sellingPrice) || 0),
      stock: Math.max(0, Math.floor(Number(v.stock) || 0))
    }));

    // For folders, quantity is always the combined Total Stock across all brand rows
    const finalQuantity = isFolder
      ? cleanVariants.reduce((sum, v) => sum + v.stock, 0)
      : parsedQty;

    // For folders, use the lowest cost price for the main overview
    const finalCost = isFolder && cleanVariants.length > 0
      ? Math.min(...cleanVariants.map(v => v.costPrice))
      : parsedCost;

    const finalRecPrice = isFolder && cleanVariants.length > 0
      ? Math.max(...cleanVariants.map(v => v.sellingPrice))
      : parsedRecPrice;

    const cleanSubTag = prodSubTag.trim() ? prodSubTag.trim().slice(0, 60) : undefined;

    const productData: Omit<Product, 'id' | 'lastUpdated'> = {
      name: finalName,
      sku: finalSku,
      categoryKey: effectiveCategoryKey,
      subTag: cleanSubTag,
      quantity: finalQuantity,
      purchaseCost: finalCost,
      minSellPrice: minPriceValue,
      recommendedSellPrice: finalRecPrice,
      warrantyMonths: parsedWarranty,
      isFolder,
      brand: isFolder ? prodBrand : undefined,
      primaryModel: isFolder ? prodPrimaryModel.trim() : undefined,
      compatibility: showUniversalFields && parsedCompatibleModels.length > 0 ? parsedCompatibleModels : undefined,
      variants: isFolder ? cleanVariants : undefined,
      boxCode: cleanBoxCode,
      glassType: cleanGlassType,
      compatibleModels: cleanCompatibleModelsStr
    };

    if (editingId) {
      updateProduct(editingId, productData);
      setStatusMessage(`✅ Asset "${finalName}" successfully updated!`);
      notify(`Updated "${finalName}" successfully.`, 'success');
      if (selectedCategoryKey !== 'all' && selectedCategoryKey !== productData.categoryKey) {
        setSelectedCategoryKey(productData.categoryKey);
      }
    } else {
      const saved = addProduct(productData);
      setStatusMessage(`✅ Asset "${saved.name}" successfully registered (Stock: ${saved.quantity})!`);
      notify(`Added "${saved.name}" to inventory.`, 'success');
      if (selectedCategoryKey !== 'all' && selectedCategoryKey !== productData.categoryKey) {
        setSelectedCategoryKey(productData.categoryKey);
      }
    }

    handleCloseForm();
    setTimeout(() => setStatusMessage(''), 4000);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim() || isSavingCategory) return;

    const gradient = PRESET_GRADIENTS[selectedGradientIdx];
    setIsSavingCategory(true);

    try {
      let alreadyNotifiedError = false;
      const handleAsyncCloudError = (errMsg: string) => {
        if (!alreadyNotifiedError) {
          alreadyNotifiedError = true;
          notify(`Category saved locally, but Firestore sync failed: ${errMsg}`, 'error');
        }
      };

      if (editingCategoryKey) {
        if (updateCategory) {
          const result = await updateCategory(
            editingCategoryKey,
            {
              name: catName.trim(),
              icon: catIcon,
              gradientFrom: gradient.from,
              gradientTo: gradient.to
            },
            handleAsyncCloudError
          );
          if (result?.cloudError) {
            handleAsyncCloudError(result.cloudError);
          } else if (result?.queuedOffline) {
            notify(`Category "${catName.trim()}" updated locally — will auto-sync to Firebase when online.`, 'warning');
          } else if (result && !result.cloudSynced) {
            notify(`Category "${catName.trim()}" updated locally. Sign in with Google to sync to cloud.`, 'warning');
          } else {
            notify(`Category "${catName.trim()}" updated and synced to Firebase.`, 'success');
          }
          setStatusMessage(`Category "${catName.trim()}" successfully updated!`);
          setTimeout(() => setStatusMessage(''), 3000);
        }
        setEditingCategoryKey(null);
        setCatName('');
      } else {
        const result = await addNewCategory(
          catName,
          catIcon,
          gradient.from,
          gradient.to,
          handleAsyncCloudError
        );

        if (result?.category) {
          setCatName('');
          setProdCategory(result.category.key);
          setIsCatFormOpen(false);
          if (result.cloudError) {
            handleAsyncCloudError(result.cloudError);
          } else if (result.queuedOffline) {
            notify(`Category "${result.category.name}" saved locally — will auto-sync to Firebase when online.`, 'warning');
          } else if (!result.cloudSynced) {
            notify(`Category "${result.category.name}" saved locally. Sign in with Google to sync to cloud.`, 'warning');
          } else {
            notify(`Category "${result.category.name}" saved & synced to Firebase.`, 'success');
          }
          setStatusMessage(`Category "${result.category.name}" successfully integrated!`);
          setTimeout(() => setStatusMessage(''), 3000);
        }
      }
    } catch (err: any) {
      notify(`Failed to save category: ${err?.message || 'Unknown Firestore error'}`, 'error');
    } finally {
      setIsSavingCategory(false);
    }
  };

  // --- FILTERED PRODUCTS ---
  const duplicateMatch = useMemo(() => {
    if (editingId || !prodName.trim()) return null;
    const targetCat = isFolder ? 'folder' : prodCategory;
    const norm = prodName.trim().toLowerCase();
    return products.find(
      (p) =>
        p.name.trim().toLowerCase() === norm &&
        (p.categoryKey || 'other').toLowerCase() === (targetCat || 'other').toLowerCase()
    );
  }, [editingId, prodName, prodCategory, isFolder, products]);

  const activeSelectedCategory = useMemo(
    () => (selectedCategoryKey !== 'all' ? categories.find((c) => c.key === selectedCategoryKey) || null : null),
    [categories, selectedCategoryKey]
  );

  const showComboMatcher = useMemo(() => {
    if (!activeSelectedCategory) return false;
    const key = activeSelectedCategory.key.toLowerCase();
    const name = activeSelectedCategory.name.toLowerCase().trim();
    return (
      key === 'folder' ||
      key === 'tempered_glass' ||
      name === 'folder & display' ||
      name === 'tempered glass'
    );
  }, [activeSelectedCategory]);

  useEffect(() => {
    if (!showComboMatcher) {
      setIsComboMatcherOpen(false);
    }
  }, [showComboMatcher]);

  const activeFormCategory = useMemo(
    () => categories.find((c) => c.key === (isFolder ? 'folder' : prodCategory)) || null,
    [categories, isFolder, prodCategory]
  );

  const subTagManagerCategory = useMemo(
    () => (subTagManagerCatKey ? categories.find((c) => c.key === subTagManagerCatKey) || null : null),
    [categories, subTagManagerCatKey]
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    return products.filter((p) => {
      const matchCategory = selectedCategoryKey === 'all' || p.categoryKey === selectedCategoryKey;
      if (!matchCategory) return false;
      if (selectedCategoryKey !== 'all' && selectedSubTag !== 'all') {
        if ((p.subTag || '').trim().toLowerCase() !== selectedSubTag.trim().toLowerCase()) {
          return false;
        }
      }
      if (tokens.length === 0) return true;

      const haystack = [
        p.name,
        p.sku,
        p.subTag,
        p.boxCode,
        p.glassType,
        p.brand,
        p.primaryModel,
        p.compatibleModels,
        ...(p.variants?.map((v) => v.quality) || [])
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      const matchFullUniversal = !!findMatchingUniversalModel(q, p.compatibleModels, p.compatibility);
      if (matchFullUniversal) return true;

      return tokens.every(
        (tok) =>
          haystack.includes(tok) ||
          !!findMatchingUniversalModel(tok, p.compatibleModels, p.compatibility)
      );
    });
  }, [products, searchQuery, selectedCategoryKey, selectedSubTag]);

  const handleEditClick = (p: Product) => {
    setEditingId(p.id);
    setProdName(p.name);
    setProdSku(p.sku || `SKU-${Math.random().toString(36).substring(2, 7).toUpperCase()}`);
    setProdCategory(p.categoryKey);
    setProdSubTag(p.subTag || '');
    setIsQuickAddTagOpen(false);
    setQuickNewSubTag('');
    setProdQuantity(p.quantity.toString());
    setProdCost(p.purchaseCost.toString());
    setProdMinPrice(p.minSellPrice !== null && p.minSellPrice !== undefined ? p.minSellPrice.toString() : '');
    setProdRecPrice(p.recommendedSellPrice.toString());
    setProdWarranty(p.warrantyMonths !== undefined && p.warrantyMonths > 0 ? p.warrantyMonths.toString() : '0');
    const folderMode = Boolean(p.isFolder || p.categoryKey === 'folder');
    setIsFolder(folderMode);
    setProdBrand(p.brand && MOBILE_BRANDS.includes(p.brand) ? p.brand : (p.brand || MOBILE_BRANDS[0]));
    setProdPrimaryModel(p.primaryModel || '');
    const mergedModelsText = p.compatibleModels || p.compatibility?.join(', ') || '';
    setProdCompatibility(mergedModelsText);
    setProdCompatibleModels(mergedModelsText);
    setProdBoxCode(p.boxCode || '');
    setProdGlassType(p.glassType || '');
    const existingVariants = (p.variants || []).map((v) => ({ ...v }));
    if (folderMode && existingVariants.length === 0) {
      setProdVariants([
        {
          quality: 'Standard',
          color: '',
          costPrice: p.purchaseCost || 0,
          sellingPrice: p.recommendedSellPrice || 0,
          stock: p.quantity || 0
        }
      ]);
      setEditingBrandIdx(0);
    } else {
      setProdVariants(existingVariants);
      setEditingBrandIdx(null);
    }
    setIsRestockOpen(false);
    setIsCategoryManagerOpen(false);
    setIsFormOpen(true);
    scrollFormIntoView();
  };

  const handleDeleteClick = async (id: string, name: string) => {
    const ok = await confirmAction({
      title: 'Delete Inventory Item?',
      message: `Are you sure you want to permanently delete "${name}" from your inventory?`,
      confirmLabel: 'Delete Item',
      destructive: true
    });
    if (!ok) return;

    deleteProduct(id);
    if (editingId === id) {
      handleCloseForm();
    }
    if (restockProduct?.id === id) {
      setIsRestockOpen(false);
      setRestockProduct(null);
    }
    notify(`"${name}" deleted from inventory.`, 'success');
    setStatusMessage(`🗑️ Asset "${name}" removed from inventory.`);
    setTimeout(() => setStatusMessage(''), 3000);
  };

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0
    }).format(val);
  };

  return (
    <div className="space-y-3.5">
      {/* STATUS NOTIFICATION ACCENT */}
      {statusMessage && (
        <div className="bg-blue-50 dark:bg-blue-500/15 border border-[#5B8DEF] text-slate-900 dark:text-white p-3 rounded-xl flex items-center gap-2 animate-bounce">
          <CheckCircle className="text-teal-700 dark:text-teal-300" size={16} />
          <p className="text-xs font-medium font-mono">{statusMessage}</p>
        </div>
      )}

      {/* SEARCH BAR & CHIPS HEADER */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-3 sm:p-4 rounded-2xl space-y-3.5 min-w-0 max-w-full overflow-hidden">
        <div className="flex flex-col gap-2.5">
          {/* Row 1: Full-width Search + OCR + Barcode Scan */}
          <div className="flex items-center gap-2 w-full min-w-0">
            <div className="relative flex-1 min-w-0">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" size={16} />
              <input
                type="text"
                placeholder="Search Name, Model (e.g. Smart 9, Itel P65), Box Code (TG-01), or SKU..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl pl-9 pr-8 py-2.5 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
              />
              {searchQuery && (
                <button 
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <X size={14} />
                </button>
              )}
            </div>
            <OcrLensButton
              compact
              label="OCR"
              title="Scan Tempered Glass / Folder Box to search inventory (Offline OCR Lens)"
              onResult={(res) => {
                if (res.models.length > 0) {
                  setSearchQuery(res.models[0]);
                  setSelectedCategoryKey('all');
                  notify(
                    res.models.length > 1
                      ? `OCR matched "${res.models[0]}" (+${res.models.length - 1} more models on box).`
                      : `OCR detected "${res.models[0]}".`,
                    'success'
                  );
                } else {
                  notify('No clear phone model text detected. Try holding the camera closer in good light.', 'warning');
                }
              }}
              onError={(msg) => notify(msg, 'error')}
            />
            <button
              type="button"
              onClick={() => setScannerTarget('search')}
              className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-blue-50 dark:bg-blue-500/15 hover:bg-blue-100 dark:hover:bg-blue-500/25 border border-blue-200 dark:border-blue-500/40 text-[#8AB4FF] text-xs font-semibold transition-colors cursor-pointer shrink-0"
              title="Scan barcode to search inventory"
            >
              <ScanBarcode size={15} />
              <span className="hidden sm:inline">Scan</span>
            </button>
          </div>

          {/* Row 2: Google Sheets 2-Way Sync & Asset Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
            <div className="flex flex-wrap items-center gap-2">
              {canManage && (
                <>
                  <button
                    type="button"
                    onClick={handleSyncInventoryToSheet}
                    disabled={isSyncingToSheet || isImportingFromSheet}
                    title="Sync all inventory categories & Folder brand rows to Google Sheet"
                    className="font-semibold text-xs py-1.5 px-3 rounded-full flex items-center gap-1.5 active:scale-[0.98] transition-all border cursor-pointer whitespace-nowrap border-teal-200 dark:border-teal-800/70 bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50 disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {isSyncingToSheet ? (
                      <Loader2 size={14} className="animate-spin shrink-0" />
                    ) : (
                      <CloudUpload size={14} className="shrink-0" />
                    )}
                    <span>{isSyncingToSheet ? 'Syncing...' : 'Sync to Sheet'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleImportInventoryFromSheet}
                    disabled={isImportingFromSheet || isSyncingToSheet}
                    title="Import & merge inventory rows from Google Sheet into the app"
                    className="font-semibold text-xs py-1.5 px-3 rounded-full flex items-center gap-1.5 active:scale-[0.98] transition-all border cursor-pointer whitespace-nowrap border-blue-200 dark:border-blue-800/70 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {isImportingFromSheet ? (
                      <Loader2 size={14} className="animate-spin shrink-0" />
                    ) : (
                      <CloudDownload size={14} className="shrink-0" />
                    )}
                    <span>{isImportingFromSheet ? 'Importing...' : 'Import from Sheet'}</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => openSafeUrl(stockSheetUrl || getOpenableInventorySheetUrl().url)}
                title="Open Shivaji Mobile Inventory Stock Google Sheet"
                className="font-semibold text-xs py-1.5 px-3 rounded-full flex items-center gap-1.5 active:scale-[0.98] transition-all border cursor-pointer whitespace-nowrap border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
              >
                <FileSpreadsheet size={14} className="shrink-0" />
                <span>Open Stock Sheet</span>
                <ExternalLink size={11} className="opacity-70 shrink-0" />
              </button>
            </div>

            {canManage && (
              <div className="flex flex-wrap items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={() => {
                    setIsCategoryManagerOpen(true);
                    setIsFormOpen(false);
                  }}
                  className="font-semibold text-xs py-1.5 px-3 sm:px-3.5 rounded-full flex items-center gap-1.5 active:scale-[0.98] transition-all border cursor-pointer whitespace-nowrap bg-[var(--theme-card)] hover:bg-[var(--theme-card-hover)] text-[var(--theme-text-secondary)] border-[var(--theme-border)]"
                >
                  <Layers size={14} className="shrink-0" /> Manage Categories
                </button>

                <button
                  onClick={() => {
                    openAddForm();
                    setIsCategoryManagerOpen(false);
                  }}
                  className="theme-accent-btn font-bold text-xs py-1.5 px-3.5 sm:px-4 rounded-full flex items-center gap-1.5 active:scale-[0.98] transition-all justify-center shadow-sm cursor-pointer whitespace-nowrap"
                >
                  <Plus size={16} strokeWidth={2.5} className="shrink-0" /> Add Asset
                </button>
              </div>
            )}
          </div>
        </div>

        {/* LIVE CATEGORY FILTER PILLS */}
        <div className="pt-1.5 min-w-0 max-w-full">
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--theme-text-muted)] mb-2 ml-1">
            Categories
          </span>
          <div className="w-full max-w-full min-w-0 flex gap-2 overflow-x-auto pb-2 no-scrollbar">
            <button
              onClick={() => setSelectedCategoryKey('all')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap active:scale-95 transition-all flex items-center gap-1.5 border flex-shrink-0 cursor-pointer ${
                selectedCategoryKey === 'all'
                  ? 'theme-accent-btn border-transparent shadow-sm font-bold'
                  : 'bg-[var(--theme-card)] text-[var(--theme-text-secondary)] border-[var(--theme-border)] hover:bg-[var(--theme-card-hover)] hover:text-[var(--theme-text)]'
              }`}
            >
              <Layers size={12} />
              All
              <span
                className="text-[10px] px-1.5 py-0.5 rounded-full font-mono tabular-nums"
                style={
                  selectedCategoryKey === 'all'
                    ? { backgroundColor: 'rgba(0,0,0,0.14)', color: 'var(--theme-accent-fg)' }
                    : { backgroundColor: 'var(--theme-input)', color: 'var(--theme-text-muted)' }
                }
              >
                {products.length}
              </span>
            </button>
            {categories.map((c) => {
              const count = products.filter(p => p.categoryKey === c.key).length;
              const isSelected = selectedCategoryKey === c.key;
              return (
                <button
                  key={c.key}
                  onClick={() => setSelectedCategoryKey(c.key)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap active:scale-95 transition-all flex items-center gap-1.5 border flex-shrink-0 cursor-pointer ${
                    isSelected
                      ? 'theme-accent-btn border-transparent shadow-sm font-bold'
                      : 'bg-[var(--theme-card)] text-[var(--theme-text-secondary)] border-[var(--theme-border)] hover:bg-[var(--theme-card-hover)] hover:text-[var(--theme-text)]'
                  }`}
                >
                  <span
                    className="w-4 h-4 rounded-full flex items-center justify-center shrink-0"
                    style={
                      isSelected
                        ? { backgroundColor: 'rgba(0,0,0,0.14)', color: 'var(--theme-accent-fg)' }
                        : { background: `linear-gradient(135deg, ${c.gradientFrom}, ${c.gradientTo})`, color: '#ffffff' }
                    }
                  >
                    <CategoryIcon name={c.icon} size={9} />
                  </span>
                  {c.name}
                  <span
                    className="text-[10px] px-1.5 py-0.5 rounded-full font-mono tabular-nums"
                    style={
                      isSelected
                        ? { backgroundColor: 'rgba(0,0,0,0.14)', color: 'var(--theme-accent-fg)' }
                        : { backgroundColor: 'var(--theme-input)', color: 'var(--theme-text-muted)' }
                    }
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 1-TAP HORIZONTAL SUB-TAG FILTER CHIPS + OWNER 'MANAGE TAGS' BUTTON */}
          {activeSelectedCategory && (
            <div className="mt-2 pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2">
              {(activeSelectedCategory.isServiceOnly || activeSelectedCategory.key === 'software_frp') && (
                <div className="bg-sky-50 dark:bg-sky-500/10 border border-sky-200 dark:border-sky-500/30 rounded-xl px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-sky-900 dark:text-sky-200 flex items-center gap-1.5">
                      <ShieldCheck size={14} className="text-sky-600 dark:text-sky-400 shrink-0" />
                      <span>Software &amp; FRP — Service-Only Category (Zero Stock Deduction)</span>
                    </p>
                    <p className="text-[10px] text-sky-700/80 dark:text-sky-300/80 mt-0.5">
                      Log FRP / Unlocking KYC entries directly with police register &amp; Google Sheet sync.
                    </p>
                  </div>
                  {onOpenFrpRegister && (
                    <button
                      type="button"
                      onClick={() => onOpenFrpRegister(true)}
                      className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer shrink-0"
                    >
                      <span>Open Software &amp; FRP Entry</span>
                      <ExternalLink size={12} />
                    </button>
                  )}
                </div>
              )}

              {((activeSelectedCategory.subTags && activeSelectedCategory.subTags.length > 0) || canManage) && (
                <div className="w-full max-w-full min-w-0 flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400 shrink-0 flex items-center gap-1">
                    <Tag size={10} />
                    Sub-Tags:
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedSubTag('all')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-all border shrink-0 cursor-pointer ${
                      selectedSubTag === 'all'
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-transparent font-bold'
                        : 'bg-slate-100/80 dark:bg-[#090D16] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-blue-400'
                    }`}
                  >
                    All ({products.filter((p) => p.categoryKey === activeSelectedCategory.key).length})
                  </button>
                  {(activeSelectedCategory.subTags || []).map((tag) => {
                    const tagCount = products.filter(
                      (p) =>
                        p.categoryKey === activeSelectedCategory.key &&
                        (p.subTag || '').toLowerCase() === tag.toLowerCase()
                    ).length;
                    const isTagActive = selectedSubTag.toLowerCase() === tag.toLowerCase();
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setSelectedSubTag(isTagActive ? 'all' : tag)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-all border shrink-0 cursor-pointer flex items-center gap-1 ${
                          isTagActive
                            ? 'bg-blue-600 text-white border-blue-600 font-bold shadow-xs'
                            : 'bg-slate-100/80 dark:bg-[#090D16] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-blue-400'
                        }`}
                      >
                        <span>{tag}</span>
                        <span className={`text-[9.5px] font-mono ${isTagActive ? 'text-white/85' : 'text-slate-400'}`}>
                          {tagCount}
                        </span>
                      </button>
                    );
                  })}
                  {canManage && addCategorySubTag && renameCategorySubTag && deleteCategorySubTag && (
                    <button
                      type="button"
                      onClick={() => setSubTagManagerCatKey(activeSelectedCategory.key)}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all border border-dashed border-amber-400 dark:border-amber-500/50 bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-500/20 shrink-0 cursor-pointer flex items-center gap-1 ml-auto"
                    >
                      <Tag size={11} />
                      <span>Manage Tags</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* MOBILE FLOATING ACTION BUTTON (FOR QUICK ADD) */}
      {!isFormOpen && canManage && (
        <button
          onClick={openAddForm}
          className="fixed bottom-6 right-6 w-14 h-14 bg-gradient-to-tr from-[#5B8DEF] to-[#2DD4BF] rounded-full flex items-center justify-center shadow-[0_8px_25px_rgba(91,141,239,0.4)] active:scale-90 transition-all z-40 border border-white/20 sm:hidden"
        >
          <Plus size={28} className="text-[#0F1117] stroke-[3]" />
        </button>
      )}

      {/* DYNAMIC POP-UP: RESTOCK / PROCUREMENT MODAL */}
      {isRestockOpen && restockProduct && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-2xl relative border-t-4 border-emerald-500 animate-fadeIn mb-6">
          <button 
            type="button"
            onClick={() => {
              setIsRestockOpen(false);
              setRestockProduct(null);
            }}
            className="absolute top-4 right-4 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white active:scale-95"
          >
            <X size={18} />
          </button>

          <div className="border-b border-slate-200 dark:border-slate-800 pb-2">
            <div className="flex items-center gap-2">
              <span className="text-xl">📥</span>
              <div>
                <h4 className="font-display font-bold text-slate-900 dark:text-white text-sm">
                  Restock / नया स्टॉक ख़रीदें (Procurement)
                </h4>
                <p className="text-[10px] text-teal-700 dark:text-teal-300 font-semibold mt-0.5 font-mono">
                  {restockProduct.name.toUpperCase()} (SKU: {restockProduct.sku})
                </p>
              </div>
            </div>
          </div>

          <form onSubmit={handleSaveRestock} className="space-y-4">
            {/* BRAND SELECTION FOR FOLDERS */}
            {(restockProduct.isFolder || restockProduct.categoryKey === 'folder') && (
              <div className="bg-slate-100/80 dark:bg-[#090D16] p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
                <div>
                  <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">
                    Select Brand / ब्रांड चुनें
                  </label>
                  <select
                    value={restockVariantIndex}
                    onChange={(e) => {
                      const idx = parseInt(e.target.value);
                      setRestockVariantIndex(idx);
                      if (idx === -1) {
                        setRestockPrice(restockProduct.purchaseCost.toString());
                        setRestockNewQualityName('');
                        setRestockNewColorName('');
                      } else {
                        const selectedVar = restockProduct.variants?.[idx];
                        if (selectedVar) {
                          setRestockPrice(selectedVar.costPrice.toString());
                          setRestockNewSellingPrice(selectedVar.sellingPrice.toString());
                        }
                      }
                    }}
                    className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                  >
                    {(restockProduct.variants || []).map((v, i) => (
                      <option key={i} value={i}>
                        {v.quality}{v.color ? ` (${v.color})` : ''} — Stock: {v.stock} (₹{v.costPrice})
                      </option>
                    ))}
                    <option value={-1}>+ Add New Brand (नया ब्रांड जोड़ें)</option>
                  </select>
                </div>

                {/* Sub-form for adding a new brand on the fly */}
                {(restockVariantIndex === -1 || !restockProduct.variants || restockProduct.variants.length === 0) && (
                  <div className="pt-2 border-t border-dashed border-slate-200 dark:border-slate-800">
                    <label className="block text-[9px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">
                      Brand Name (e.g. Moxey, Bazwad, ST, Diamond, KDM)
                    </label>
                    <input
                      type="text"
                      list="folder-brand-suggestions-restock"
                      placeholder="e.g. Moxey"
                      value={restockNewQualityName}
                      onChange={(e) => setRestockNewQualityName(e.target.value)}
                      className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                      required={restockVariantIndex === -1 || !restockProduct.variants || restockProduct.variants.length === 0}
                    />
                    <datalist id="folder-brand-suggestions-restock">
                      {FOLDER_BRAND_SUGGESTIONS.map((b) => (
                        <option key={b} value={b} />
                      ))}
                    </datalist>
                  </div>
                )}
              </div>
            )}

            {/* QTY & PRICE & SELLING PRICE INPUTS */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">
                  New Quantity Added (नया स्टॉक संख्या)
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  value={restockQty}
                  onChange={(e) => setRestockQty(cleanNumberInput(e.target.value))}
                  placeholder="e.g. 20"
                  className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">
                  Unit Purchase Cost / ख़रीद कीमत (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  required
                  value={restockPrice}
                  onChange={(e) => setRestockPrice(cleanNumberInput(e.target.value))}
                  placeholder="e.g. 800"
                  className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-mono"
                />
              </div>
            </div>

            {/* SELLING PRICE UPDATE */}
            <div>
              <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">
                {restockProduct.isFolder ? "Update Variant Selling Price / बिक्री कीमत (₹)" : "Update Recommended Selling Price (₹)"}
              </label>
              <input
                type="number"
                min="0"
                value={restockNewSellingPrice}
                onChange={(e) => setRestockNewSellingPrice(cleanNumberInput(e.target.value))}
                placeholder={restockProduct.recommendedSellPrice.toString()}
                className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-mono"
              />
              <span className="text-[9px] text-slate-500 dark:text-slate-400 block mt-1">
                This will automatically update the selling price for future transactions.
              </span>
            </div>

            {/* DATE & REMARKS */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">
                  Purchase Date / ख़रीद की तारीख
                </label>
                <input
                  type="date"
                  required
                  value={restockDate}
                  onChange={(e) => setRestockDate(e.target.value)}
                  className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">
                  Supplier / Notes (विवरण - optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Nehru Place, Batch 3"
                  value={restockNotes}
                  onChange={(e) => setRestockNotes(e.target.value)}
                  className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                />
              </div>
            </div>

            {/* TOTAL COST CALCULATION PREVIEW */}
            <div className="bg-emerald-950/15 border border-dashed border-emerald-200 dark:border-emerald-500/35 p-3 rounded-xl flex items-center justify-between">
              <div>
                <span className="block text-[10px] text-slate-500 dark:text-slate-400">Total Purchase Investment / कुल खर्च</span>
                <span className="text-[9px] text-slate-500 dark:text-slate-400 font-mono">
                  {restockQty || '0'} Qty × ₹{restockPrice || '0'}
                </span>
              </div>
              <span className="text-sm font-bold font-mono text-teal-700 dark:text-teal-300">
                {formatCurrency((parseInt(restockQty) || 0) * (parseFloat(restockPrice) || 0))}
              </span>
            </div>

            {/* BUTTONS */}
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setIsRestockOpen(false);
                  setRestockProduct(null);
                }}
                className="flex-1 bg-transparent border border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white text-xs py-2 rounded-xl transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 bg-gradient-to-r from-emerald-500 to-[#2DD4BF] text-[#0F1117] font-bold text-xs py-2 rounded-xl active:scale-95 transition-transform shadow-[0_4px_15px_rgba(45,212,191,0.2)]"
              >
                📥 Confirm Restock (स्टॉक दर्ज करें)
              </button>
            </div>
          </form>
        </div>
      )}

      {/* DYNAMIC POP-UP: ADD/EDIT PRODUCT DRAWER */}
      {isFormOpen && (
        <div ref={formDrawerRef} className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-4 shadow-2xl relative scroll-mt-24">
          <button 
            type="button"
            onClick={handleCloseForm}
            className="absolute top-4 right-4 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white active:scale-95"
          >
            <X size={18} />
          </button>

          <div className="border-b border-slate-200 dark:border-slate-800 pb-2">
            <h4 className="font-display font-bold text-slate-900 dark:text-white text-sm">
              {editingId ? 'Modify Inventory Asset Specifications' : 'Integrate New Cockpit Asset'}
            </h4>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">Maintain security parameters and floor safeguarding prices</p>
          </div>

          <form onSubmit={handleSaveProduct} className="space-y-4">
            {/* TYPE TOGGLE */}
            <div className="flex items-center justify-between bg-slate-100/80 dark:bg-[#090D16] p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Smartphone size={16} className={isFolder ? "text-[#5B8DEF]" : "text-gray-500"} />
                <div>
                  <p className="text-[10px] font-bold text-slate-900 dark:text-white uppercase tracking-wider">Mobile Folder Mode</p>
                  <p className="text-[8px] text-slate-500 dark:text-slate-400">Enable universal compatibility & variants</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const newIsFolder = !isFolder;
                  setIsFolder(newIsFolder);
                  if (newIsFolder) {
                    setProdCategory('folder');
                    if (prodVariants.length === 0) {
                      setProdVariants([createEmptyBrandRow()]);
                      setEditingBrandIdx(0);
                    }
                  } else {
                    const firstNonFolder = categories.find(c => c.key !== 'folder')?.key || 'charger';
                    setProdCategory(firstNonFolder);
                    setEditingBrandIdx(null);
                  }
                }}
                className={`w-10 h-5 rounded-full transition-all relative ${isFolder ? 'bg-[#5B8DEF]' : 'bg-slate-100 dark:bg-slate-800'}`}
              >
                <div className={`absolute top-1 w-3 h-3 rounded-full bg-white transition-all ${isFolder ? 'right-1' : 'left-1'}`} />
              </button>
            </div>

            {isFolder && (
              <div className="space-y-4 animate-fadeIn">
                {/* BRAND & PRIMARY MODEL */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">Brand</label>
                    <select
                      value={prodBrand}
                      onChange={(e) => {
                        const nextBrand = e.target.value;
                        const prevBrand = prodBrand;
                        setProdBrand(nextBrand);
                        setProdName((prevName) =>
                          syncFolderDisplayName(prevName, prevBrand, nextBrand, prodPrimaryModel, prodPrimaryModel)
                        );
                      }}
                      className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                    >
                      {!MOBILE_BRANDS.includes(prodBrand) && prodBrand && (
                        <option value={prodBrand}>{prodBrand}</option>
                      )}
                      {MOBILE_BRANDS.map(b => <option key={b} value={b}>{b}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">Primary Model</label>
                    <input
                      type="text"
                      value={prodPrimaryModel}
                      onChange={(e) => {
                        const nextModel = e.target.value;
                        const prevModel = prodPrimaryModel;
                        setProdPrimaryModel(nextModel);
                        setProdName((prevName) =>
                          syncFolderDisplayName(prevName, prodBrand, prodBrand, prevModel, nextModel)
                        );
                      }}
                      placeholder="e.g. Realme 5"
                      className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                      required={isFolder}
                    />
                  </div>
                </div>

                {/* EDITABLE FOLDER / COMBO DISPLAY NAME */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400">
                      Folder / Combo Display Name
                    </label>
                    <button
                      type="button"
                      onClick={() => setProdName(`${prodBrand} ${prodPrimaryModel} Combo`.replace(/\s+/g, ' ').trim())}
                      className="text-[9px] font-mono text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Auto-fill from Brand & Model
                    </button>
                  </div>
                  <input
                    type="text"
                    value={prodName}
                    onChange={(e) => setProdName(e.target.value)}
                    placeholder={`e.g. ${prodBrand} ${prodPrimaryModel || 'A15'} Combo`}
                    className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                    required={isFolder}
                  />
                </div>

                {/* Compatibility is now handled in the unified Universal Fitting & Rack Details section below */}

                {/* SIMPLE FOLDER BRAND ROWS (ADD / EDIT / DELETE) */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 font-semibold">
                        Folder Brands
                      </label>
                      <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200">
                        Total: {prodVariants.reduce((sum, v) => sum + Math.max(0, Number(v.stock) || 0), 0)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const nextIdx = prodVariants.length;
                        setProdVariants((prev) => [...prev, createEmptyBrandRow()]);
                        setEditingBrandIdx(nextIdx);
                      }}
                      className="text-[10px] px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/40 text-blue-600 dark:text-blue-400 font-bold hover:bg-blue-100 dark:hover:bg-blue-500/25 transition-colors cursor-pointer"
                    >
                      + Add Brand
                    </button>
                  </div>

                  <datalist id="folder-brand-suggestions">
                    {FOLDER_BRAND_SUGGESTIONS.map((b) => (
                      <option key={b} value={b} />
                    ))}
                  </datalist>

                  {prodVariants.length === 0 ? (
                    <div className="bg-slate-100/70 dark:bg-[#090D16] border border-dashed border-slate-200 dark:border-slate-800 rounded-xl p-3 text-center">
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">
                        No brands yet. Tap <span className="font-bold text-blue-600 dark:text-blue-400">+ Add Brand</span> to add Moxey, Bazwad, ST, Diamond, KDM, or any brand.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                      {prodVariants.map((v, i) => {
                        const isEditingRow = editingBrandIdx === i;
                        const handleRemoveBrandRow = () => {
                          setProdVariants((prev) => prev.filter((_, idx) => idx !== i));
                          setEditingBrandIdx((curr) => {
                            if (curr === null) return null;
                            if (curr === i) return null;
                            return curr > i ? curr - 1 : curr;
                          });
                        };

                        if (!isEditingRow) {
                          return (
                            <div
                              key={i}
                              className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 px-2.5 py-2 rounded-xl flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                  {v.quality.trim() || 'Unnamed Brand'}
                                </p>
                                <div className="flex items-center gap-2.5 text-[10px] font-mono text-slate-600 dark:text-slate-400 mt-0.5 flex-wrap">
                                  <span>Buy: ₹{v.costPrice || 0}</span>
                                  <span className="text-teal-700 dark:text-teal-300 font-semibold">Sell: ₹{v.sellingPrice || 0}</span>
                                  <span className={v.stock === 0 ? 'text-slate-400 dark:text-slate-500' : 'text-slate-700 dark:text-slate-300 font-semibold'}>
                                    Stock: {v.stock || 0}
                                  </span>
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setEditingBrandIdx(i)}
                                  className="px-2 py-1 rounded-lg bg-blue-50 dark:bg-blue-500/15 hover:bg-blue-100 dark:hover:bg-blue-500/25 border border-blue-200 dark:border-blue-500/35 text-blue-600 dark:text-blue-400 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                                  title="Edit Brand"
                                >
                                  <Edit3 size={11} />
                                  <span>Edit</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={handleRemoveBrandRow}
                                  className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 border border-rose-200 dark:border-rose-500/35 text-rose-600 dark:text-rose-400 cursor-pointer"
                                  title="Delete Brand"
                                >
                                  <Trash2 size={12} />
                                </button>
                              </div>
                            </div>
                          );
                        }

                        return (
                          <div
                            key={i}
                            className="bg-slate-100/90 dark:bg-[#090D16] border border-blue-300 dark:border-blue-500/40 p-2.5 rounded-xl space-y-2"
                          >
                            <div className="flex items-end gap-2">
                              <div className="flex-1 min-w-0">
                                <label className="block text-[8.5px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-0.5">
                                  Brand Name
                                </label>
                                <input
                                  type="text"
                                  list="folder-brand-suggestions"
                                  value={v.quality}
                                  onChange={(e) => {
                                    const nextQuality = e.target.value;
                                    setProdVariants((prev) =>
                                      prev.map((item, idx) => (idx === i ? { ...item, quality: nextQuality } : item))
                                    );
                                  }}
                                  placeholder="Moxey, Bazwad, ST, Diamond, KDM..."
                                  className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() => setEditingBrandIdx(null)}
                                className="px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold cursor-pointer shrink-0"
                                title="Done Editing Brand"
                              >
                                Done
                              </button>
                              <button
                                type="button"
                                onClick={handleRemoveBrandRow}
                                className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 border border-rose-200 dark:border-rose-500/35 text-rose-600 dark:text-rose-400 cursor-pointer shrink-0"
                                title="Delete Brand"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>

                            <div className="grid grid-cols-3 gap-2">
                              <div>
                                <label className="block text-[8px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-0.5">
                                  Purchase (₹)
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  value={v.costPrice === 0 ? '' : v.costPrice}
                                  placeholder="0"
                                  onChange={(e) => {
                                    const nextCost = parseFloat(e.target.value) || 0;
                                    setProdVariants((prev) =>
                                      prev.map((item, idx) => (idx === i ? { ...item, costPrice: nextCost } : item))
                                    );
                                  }}
                                  className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500"
                                />
                              </div>
                              <div>
                                <label className="block text-[8px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-0.5">
                                  Selling (₹)
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  value={v.sellingPrice === 0 ? '' : v.sellingPrice}
                                  placeholder="0"
                                  onChange={(e) => {
                                    const nextSell = parseFloat(e.target.value) || 0;
                                    setProdVariants((prev) =>
                                      prev.map((item, idx) => (idx === i ? { ...item, sellingPrice: nextSell } : item))
                                    );
                                  }}
                                  className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500"
                                />
                              </div>
                              <div>
                                <label className="block text-[8px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-0.5">
                                  Stock
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  value={v.stock === 0 ? '' : v.stock}
                                  placeholder="0"
                                  onChange={(e) => {
                                    const nextStock = Math.max(0, parseInt(e.target.value) || 0);
                                    setProdVariants((prev) =>
                                      prev.map((item, idx) => (idx === i ? { ...item, stock: nextStock } : item))
                                    );
                                  }}
                                  className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-500"
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* NAME */}
            {!isFolder && (
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">Asset Name</label>
                <input
                  type="text"
                  value={prodName}
                  onChange={(e) => setProdName(e.target.value)}
                  placeholder="e.g. Liquid Silicone Case"
                  className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                  required={!isFolder}
                />
                {duplicateMatch && !editingId && (
                  <div className="mt-2 bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/35 rounded-xl p-2.5 flex items-start justify-between gap-2">
                    <div className="text-[10px] text-amber-200 leading-relaxed">
                      <span className="font-bold">⚠️ Existing Item Detected:</span> "{duplicateMatch.name}" is already in inventory (Stock: {duplicateMatch.quantity} pcs). Saving will add the new quantity to this existing product without creating duplicate entries.
                    </div>
                    <button
                      type="button"
                      onClick={() => handleEditClick(duplicateMatch)}
                      className="text-[9px] font-bold text-amber-700 dark:text-amber-300 hover:text-slate-900 dark:hover:text-white bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 dark:hover:bg-amber-500/25 px-2 py-1 rounded-lg shrink-0 border border-amber-200 dark:border-amber-500/35 active:scale-95"
                    >
                      Edit Existing
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* SKU & CATEGORY */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">SKU Code</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={prodSku}
                    onChange={(e) => setProdSku(e.target.value)}
                    placeholder="COV-SIL-01"
                    className="flex-1 min-w-0 bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-mono"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setScannerTarget('sku')}
                    title="Scan Barcode into SKU"
                    className="p-2 rounded-xl bg-blue-50 dark:bg-blue-500/15 hover:bg-blue-100 dark:hover:bg-blue-500/25 border border-blue-200 dark:border-blue-500/40 text-[#8AB4FF] transition-colors cursor-pointer shrink-0"
                  >
                    <ScanBarcode size={14} />
                  </button>
                </div>
              </div>
              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400">Category</label>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCategoryKey(null);
                      setIsCatFormOpen(!isCatFormOpen);
                    }}
                    className="text-[10px] text-blue-600 dark:text-blue-400 font-semibold hover:underline flex items-center gap-0.5"
                  >
                    + Custom
                  </button>
                </div>
                <select
                  value={isFolder ? 'folder' : prodCategory}
                  onChange={(e) => {
                    const val = e.target.value;
                    setProdCategory(val);
                    setProdSubTag('');
                    if (val === 'folder') {
                      setIsFolder(true);
                      if (prodVariants.length === 0) {
                        setProdVariants([createEmptyBrandRow()]);
                        setEditingBrandIdx(0);
                      }
                    } else {
                      setIsFolder(false);
                      setEditingBrandIdx(null);
                    }
                  }}
                  className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                >
                  {categories.map((c) => (
                    <option key={c.key} value={c.key}>{c.name}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* OPTIONAL SUB-TAG / TYPE SELECTOR */}
            {activeFormCategory && (
              <div className="bg-slate-100/70 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[10px] font-mono uppercase text-slate-600 dark:text-slate-300 font-semibold flex items-center gap-1">
                    <Tag size={11} className="text-blue-600 dark:text-blue-400" />
                    <span>Sub-Tag / Type (Optional) — {activeFormCategory.name}</span>
                  </label>
                  {canManage && addCategorySubTag && (
                    <button
                      type="button"
                      onClick={() => setIsQuickAddTagOpen((prev) => !prev)}
                      className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      {isQuickAddTagOpen ? 'Cancel' : '+ New Tag'}
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={prodSubTag}
                    onChange={(e) => setProdSubTag(e.target.value)}
                    className="flex-1 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                  >
                    <option value="">-- No Sub-Tag (Optional) --</option>
                    {prodSubTag &&
                      !(activeFormCategory.subTags || []).some(
                        (t) => t.toLowerCase() === prodSubTag.toLowerCase()
                      ) && <option value={prodSubTag}>{prodSubTag}</option>}
                    {(activeFormCategory.subTags || []).map((tag) => (
                      <option key={tag} value={tag}>
                        {tag}
                      </option>
                    ))}
                  </select>
                  {canManage && addCategorySubTag && renameCategorySubTag && deleteCategorySubTag && (
                    <button
                      type="button"
                      onClick={() => setSubTagManagerCatKey(activeFormCategory.key)}
                      className="px-2.5 py-2 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-[10px] font-bold text-slate-700 dark:text-slate-300 hover:border-amber-400 shrink-0 cursor-pointer"
                      title="Manage Sub-Tags for this Category"
                    >
                      Manage
                    </button>
                  )}
                </div>

                {isQuickAddTagOpen && canManage && addCategorySubTag && (
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={quickNewSubTag}
                      onChange={(e) => setQuickNewSubTag(e.target.value)}
                      placeholder="e.g. Fast Charger, Type-C OTG, T-7000 Glue..."
                      maxLength={60}
                      className="flex-1 bg-white dark:bg-[#111827] border border-blue-300 dark:border-blue-500/40 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        const trimmed = quickNewSubTag.trim();
                        if (!trimmed) return;
                        const ok = await addCategorySubTag(activeFormCategory.key, trimmed);
                        if (ok) {
                          setProdSubTag(trimmed);
                          setQuickNewSubTag('');
                          setIsQuickAddTagOpen(false);
                          notify(`Added sub-tag "${trimmed}" to ${activeFormCategory.name}.`, 'success');
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer shrink-0"
                    >
                      Save Tag
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* DYNAMIC FORM INLINE: ADD CUSTOM CATEGORY */}
            {isCatFormOpen && (
              <div className="bg-slate-100/80 dark:bg-[#090D16] border border-blue-200 dark:border-blue-500/40 p-3.5 rounded-xl space-y-3">
                <div className="flex justify-between items-center pb-1 border-b border-slate-200 dark:border-slate-800">
                  <span className="text-[11px] font-mono text-blue-600 dark:text-blue-400 font-semibold">Custom Category Factory</span>
                  <button type="button" onClick={() => setIsCatFormOpen(false)} className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white">
                    <X size={12} />
                  </button>
                </div>

                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[9px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">Category Name</label>
                    <input
                      type="text"
                      placeholder="e.g. Tempered Glass"
                      value={catName}
                      onChange={(e) => setCatName(e.target.value)}
                      className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                    />
                  </div>

                  {/* Icon selector */}
                  <div>
                    <label className="block text-[9px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1.5">Pick System Signatures</label>
                    <div className="grid grid-cols-5 gap-1">
                      {NATIVE_ICONS.map((ico) => (
                        <button
                          key={ico.name}
                          type="button"
                          onClick={() => setCatIcon(ico.name)}
                          className={`p-1.5 rounded-md flex items-center justify-center transition-all ${
                            catIcon === ico.name ? 'bg-blue-600 text-white' : 'bg-white dark:bg-[#111827] text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-800'
                          }`}
                          title={ico.label}
                        >
                          <CategoryIcon name={ico.name} size={14} />
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Gradient color selector */}
                  <div>
                    <label className="block text-[9px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1.5">Aesthetic Gradient Pair</label>
                    <div className="flex gap-1.5 overflow-x-auto pb-1">
                      {PRESET_GRADIENTS.map((g, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => setSelectedGradientIdx(i)}
                          className={`w-6 h-6 rounded-full flex-shrink-0 relative ${
                            selectedGradientIdx === i ? 'ring-2 ring-white ring-offset-2 ring-offset-[#0F1117]' : ''
                          }`}
                          style={{ background: `linear-gradient(135deg, ${g.from}, ${g.to})` }}
                          title={g.label}
                        />
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleSaveCategory}
                    disabled={!catName.trim() || isSavingCategory}
                    className="w-full bg-gradient-to-r from-[#2DD4BF] to-[#5B8DEF] text-[#0F1117] font-bold text-[10px] py-1.5 rounded-lg transition-transform active:scale-95 disabled:opacity-50"
                  >
                    {isSavingCategory ? 'Saving Category...' : 'Integrate Category (addCategoryKey)'}
                  </button>
                </div>
              </div>
            )}

            {/* UNIVERSAL GLASS / FITTING & RACK FIELDS (Tempered Glass, Folder, Cover) */}
            {isUniversalFittingCategory(isFolder ? 'folder' : prodCategory) && (
              <div className="bg-slate-100/80 dark:bg-[#090D16] border border-cyan-200 dark:border-cyan-500/35 rounded-xl p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded-lg bg-gradient-to-tr from-[#06B6D4] to-[#3B82F6] flex items-center justify-center shrink-0">
                      <Shield size={12} className="text-slate-900 dark:text-white" />
                    </div>
                    <div>
                      <p className="text-[11px] font-bold text-slate-900 dark:text-white leading-tight">
                        Universal Fitting & Rack Details
                      </p>
                      <p className="text-[9px] text-slate-500 dark:text-slate-400">
                        Optional box code, glass quality & universal model list for instant counter search
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-mono uppercase text-cyan-700 dark:text-cyan-300 mb-1">
                      Box / Rack Code (Optional)
                    </label>
                    <input
                      type="text"
                      value={prodBoxCode}
                      onChange={(e) => setProdBoxCode(e.target.value.toUpperCase())}
                      placeholder="e.g. TG-01, TG-02, RACK-A4"
                      maxLength={40}
                      className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-cyan-400 font-mono uppercase"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-mono uppercase text-cyan-700 dark:text-cyan-300 mb-1">
                      Glass Type / Quality (Optional)
                    </label>
                    <select
                      value={prodGlassType}
                      onChange={(e) => setProdGlassType(e.target.value)}
                      className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-cyan-400"
                    >
                      <option value="">-- Select Quality / Optional --</option>
                      {GLASS_TYPES.map((gType) => (
                        <option key={gType} value={gType}>
                          {gType}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <label className="block text-[10px] font-mono uppercase text-cyan-700 dark:text-cyan-300">
                        Compatible Models (Universal Fitting List)
                      </label>
                      {parseCompatibleModelsList(prodCompatibleModels).length > 0 && (
                        <span className="text-[9px] font-mono font-bold text-cyan-700 dark:text-cyan-300 bg-cyan-50 dark:bg-cyan-500/15 border border-cyan-200 dark:border-cyan-500/35 px-1.5 py-0.5 rounded">
                          {parseCompatibleModelsList(prodCompatibleModels).length} models
                        </span>
                      )}
                    </div>
                    <OcrLensButton
                      label="Scan Box / OCR Lens"
                      title="Scan tempered glass or display folder box with camera to auto-fill compatible models offline"
                      onResult={(res) => {
                        if (res.models.length === 0) {
                          notify(
                            'No model names could be read from that photo. Hold steady with clear lighting on the model list.',
                            'warning'
                          );
                          return;
                        }
                        const merged = appendModelsToText(prodCompatibleModels, res.models);
                        setProdCompatibleModels(merged);
                        setProdCompatibility(merged);
                        notify(
                          `Added ${res.models.length} model${res.models.length > 1 ? 's' : ''} from box: ${res.formatted}`,
                          'success'
                        );
                      }}
                      onError={(msg) => notify(msg, 'error')}
                    />
                  </div>
                  <div className="flex items-start gap-2">
                    <textarea
                      rows={3}
                      value={prodCompatibleModels}
                      onChange={(e) => {
                        setProdCompatibleModels(e.target.value);
                        setProdCompatibility(e.target.value);
                      }}
                      placeholder="Type, paste, or tap 📷 Scan Box (e.g. Realme 5, C33, C30s, Y16, Tecno Pop 9, Smart 9)"
                      maxLength={2000}
                      className="flex-1 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-cyan-400 leading-relaxed resize-y"
                    />
                  </div>
                  {parseCompatibleModelsList(prodCompatibleModels).length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-2 max-h-20 overflow-y-auto pr-1">
                      {parseCompatibleModelsList(prodCompatibleModels).slice(0, 12).map((model, idx) => (
                        <span
                          key={idx}
                          className="text-[9px] font-mono bg-white dark:bg-[#111827] text-cyan-200 border border-cyan-200 dark:border-cyan-500/35 px-1.5 py-0.5 rounded"
                        >
                          {model}
                        </span>
                      ))}
                      {parseCompatibleModelsList(prodCompatibleModels).length > 12 && (
                        <span className="text-[9px] font-mono text-slate-500 dark:text-slate-400 px-1.5 py-0.5">
                          +{parseCompatibleModelsList(prodCompatibleModels).length - 12} more
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* QUANTITY & PURCHASE COST */}
            {!isFolder && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">Opening Stock Qty</label>
                  <input
                    type="number"
                    min="0"
                    value={prodQuantity}
                    onChange={(e) => setProdQuantity(cleanNumberInput(e.target.value))}
                    className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-mono"
                    required={!isFolder}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">Unit Purchase Cost (₹)</label>
                  <input
                    type="number"
                    min="1"
                    value={prodCost}
                    onChange={(e) => setProdCost(cleanNumberInput(e.target.value))}
                    className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-mono"
                    required={!isFolder}
                  />
                </div>
              </div>
            )}

            {/* MIN PRICE (FLOOR SAFEGUARD) & RECOMMENDED PRICE */}
            {!isFolder && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center gap-1 mb-1">
                    <label className="text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400">Min Sell Price (₹)</label>
                    <span className="group relative">
                      <Info size={11} className="text-slate-500 dark:text-slate-400 cursor-pointer hover:text-slate-900 dark:hover:text-white" />
                      <span className="opacity-0 group-hover:opacity-100 pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1 bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 text-[9px] text-slate-700 dark:text-slate-300 p-1.5 rounded w-44 shadow-lg leading-relaxed transition-opacity">
                        Secure Floor Safeguard. Transactions below this floor are strictly blocked. Fallback is purchase cost.
                      </span>
                    </span>
                  </div>
                  <input
                    type="number"
                    min="0"
                    value={prodMinPrice}
                    onChange={(e) => setProdMinPrice(cleanNumberInput(e.target.value))}
                    placeholder="Optional (falls back to cost)"
                    className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">Rec. Selling Price (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={prodRecPrice}
                    onChange={(e) => setProdRecPrice(cleanNumberInput(e.target.value))}
                    className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-mono"
                    required={!isFolder}
                  />
                </div>
              </div>
            )}

            {/* UNIVERSAL OPTIONAL WARRANTY SELECTOR */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400 mb-1">
                  Warranty Period (वारंटी अवधि · Optional)
                </label>
                <select
                  value={prodWarranty || '0'}
                  onChange={(e) => setProdWarranty(e.target.value)}
                  className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400"
                >
                  {WARRANTY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={String(opt.value)}>
                      {opt.label} ({opt.hindi})
                    </option>
                  ))}
                  {prodWarranty &&
                    (parseFloat(prodWarranty) || 0) > 0 &&
                    !WARRANTY_OPTIONS.some((o) => String(o.value) === prodWarranty) && (
                      <option value={prodWarranty}>{prodWarranty} Months (Legacy)</option>
                    )}
                </select>
              </div>
              <div className="flex flex-col justify-end">
                <div
                  className={`text-[10px] font-mono p-2 rounded-xl border flex items-center gap-1.5 h-[36px] ${
                    (parseFloat(prodWarranty) || 0) > 0
                      ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300 font-bold'
                      : 'bg-slate-100/80 dark:bg-[#090D16] border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <span>🛡️</span>
                  <span>
                    {(parseFloat(prodWarranty) || 0) > 0
                      ? `${formatWarrantyDuration(parseFloat(prodWarranty))} Auto-Printed on Bills`
                      : 'No Warranty (Standard Sale)'}
                  </span>
                </div>
              </div>
            </div>

            {/* FLOOR VALUE PREVIEW BANNER */}
            <div className="bg-slate-100/80 dark:bg-[#090D16] border border-dashed border-slate-200 dark:border-slate-800 rounded-xl p-2.5 text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between">
              <span>Secure Profit Margin Floor:</span>
              <span className="font-mono text-[#EF4444] font-semibold">
                {prodMinPrice.trim() !== '' ? formatCurrency(parseFloat(prodMinPrice) || 0) : formatCurrency(parseFloat(prodCost) || 0)}
              </span>
            </div>

            {/* BUTTONS */}
            <div className="flex flex-wrap gap-2 pt-2">
              {editingId && canManage && (
                <button
                  type="button"
                  onClick={() => handleDeleteClick(editingId, prodName.trim() || `${prodBrand} ${prodPrimaryModel}`.trim() || 'this item')}
                  className="px-3 py-2 bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 border border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-400 font-semibold text-xs rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer"
                  title="Delete this product permanently"
                >
                  <Trash2 size={13} />
                  <span>Delete</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleCloseForm}
                className="flex-1 bg-transparent border border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white text-xs py-2 rounded-xl transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 bg-gradient-to-r from-[#5B8DEF] to-[#2DD4BF] text-[#0F1117] font-semibold text-xs py-2 rounded-xl active:scale-95 transition-transform cursor-pointer"
              >
                {editingId ? 'Apply Update' : 'Publish Asset'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* UNIVERSAL COMBO MATCH FINDER TOOL (Folder & Display / Tempered Glass only, collapsible) */}
      {showComboMatcher && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
          <button
            type="button"
            onClick={() => setIsComboMatcherOpen((prev) => !prev)}
            className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
            aria-expanded={isComboMatcherOpen}
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-6 h-6 rounded-md bg-gradient-to-tr from-[#5B8DEF] to-[#2DD4BF]/80 flex items-center justify-center shrink-0">
                <Sparkles size={12} className="text-[#0F1117] stroke-[2.5]" />
              </div>
              <span className="font-display font-bold text-slate-900 dark:text-white text-[11px] uppercase tracking-wide truncate">
                Universal Combo Matcher
                {!isComboMatcherOpen && (
                  <span className="font-sans font-normal normal-case tracking-normal text-slate-500 dark:text-slate-400">
                    {' '}— Click to open
                  </span>
                )}
              </span>
            </div>
            {isComboMatcherOpen ? (
              <ChevronUp size={15} className="text-slate-500 dark:text-slate-400 shrink-0" />
            ) : (
              <ChevronDown size={15} className="text-slate-500 dark:text-slate-400 shrink-0" />
            )}
          </button>

          {isComboMatcherOpen && (
            <div className="px-3.5 pb-3.5 pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              {/* Search input field + Offline OCR Lens */}
              <div className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" size={14} />
                  <input
                    type="text"
                    placeholder="Type or scan model (e.g., C30s, Y16, Samsung A15, Realme 5...)"
                    value={comboSearchQuery}
                    onChange={(e) => setComboSearchQuery(e.target.value)}
                    className="w-full bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl pl-9 pr-9 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 dark:focus:border-blue-400 font-mono"
                  />
                  {comboSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setComboSearchQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
                <OcrLensButton
                  compact
                  label="Scan Box"
                  title="Scan Box / OCR Lens to match universal tempered glass or folder models offline"
                  onResult={(res) => {
                    if (res.models.length > 0) {
                      setComboSearchQuery(res.models[0]);
                      notify(
                        res.models.length > 1
                          ? `Searching universal fit for "${res.models[0]}" (found: ${res.formatted})`
                          : `Searching universal fit for "${res.models[0]}"`,
                        'success'
                      );
                    } else {
                      notify('No model text detected from image. Try a clearer close-up shot.', 'warning');
                    }
                  }}
                  onError={(msg) => notify(msg, 'error')}
                />
              </div>

              {/* Match results list (only shown when a query is entered) */}
              {comboSearchQuery.trim() && (
                <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1 no-scrollbar animate-fadeIn">
                  {matchedCombos.length === 0 ? (
                    <div className="p-3 text-center bg-slate-100/80 dark:bg-[#090D16] rounded-xl border border-slate-200 dark:border-slate-800">
                      <p className="text-slate-500 dark:text-slate-400 font-mono text-[9px] uppercase">No matching combos in database</p>
                      <button
                        type="button"
                        onClick={() => {
                          handleAddComboToInventory(
                            'Other',
                            comboSearchQuery,
                            `${comboSearchQuery} Custom Combo`,
                            []
                          );
                        }}
                        className="mt-1.5 text-[10px] font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        + Add Custom Combo For "{comboSearchQuery}" Instead
                      </button>
                    </div>
                  ) : (
                    matchedCombos.map((match, idx) => (
                      <div
                        key={idx}
                        className="bg-slate-100/80 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2.5 hover:border-slate-300 dark:hover:border-slate-600 transition-all"
                      >
                        <div className="flex justify-between items-start">
                          <div>
                            <span className="text-[8px] font-mono font-bold bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded text-teal-700 dark:text-teal-300 border border-[#2B344D]">
                              {match.brand.toUpperCase()}
                            </span>
                            <h5 className="text-[10px] font-bold text-slate-900 dark:text-white mt-1">{match.comboName}</h5>
                          </div>

                          {match.existingProduct ? (
                            <span className="text-[8px] font-mono font-bold bg-[#10B981]/10 text-[#10B981] border border-[#10B981]/20 px-1.5 py-0.5 rounded">
                              📦 {match.existingProduct.quantity} IN STOCK
                            </span>
                          ) : (
                            <span className="text-[8px] font-mono font-bold bg-amber-50 dark:bg-amber-500/15 text-amber-500 border border-amber-200 dark:border-amber-500/35 px-1.5 py-0.5 rounded">
                              ⚠️ NOT IN STOCK
                            </span>
                          )}
                        </div>

                        {/* Interchangeable models list */}
                        <div>
                          <span className="block text-[8px] font-mono uppercase text-slate-500 dark:text-slate-400 tracking-wider mb-1">
                            Interchangeable Models (कम्बो फिट मॉडल्स)
                          </span>
                          <div className="flex flex-wrap gap-1">
                            <span className="text-[8.5px] font-mono font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-800">
                              {match.brand} {match.primaryModel} (Primary)
                            </span>
                            {match.compatibleModels.map((m, i) => (
                              <span
                                key={i}
                                className="text-[8.5px] font-mono text-slate-500 dark:text-slate-400 bg-white dark:bg-[#111827] px-2 py-0.5 rounded border border-dashed border-slate-200 dark:border-slate-800"
                              >
                                {m.startsWith(match.brand) ? m : `${match.brand} ${m}`}
                              </span>
                            ))}
                          </div>
                        </div>

                        {/* Action buttons */}
                        <div className="flex justify-end gap-1.5 pt-1 border-t border-dashed border-gray-900">
                          {match.existingProduct ? (
                            <>
                              {canManage && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenRestock(match.existingProduct!)}
                                    className="text-[9px] font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 px-2.5 py-1 rounded-lg border border-emerald-200 dark:border-emerald-500/35 flex items-center gap-1 active:scale-95 transition-all cursor-pointer"
                                  >
                                    <PlusCircle size={10} />
                                    <span>Restock</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleEditClick(match.existingProduct!)}
                                    className="text-[9px] font-bold text-[#8AB4FF] hover:text-slate-900 dark:hover:text-white bg-blue-50 dark:bg-blue-500/15 hover:bg-blue-100 dark:hover:bg-blue-500/25 px-2.5 py-1 rounded-lg border border-blue-200 dark:border-blue-500/40 flex items-center gap-1 active:scale-95 transition-all cursor-pointer"
                                  >
                                    <Edit3 size={10} />
                                    <span>Edit</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteClick(match.existingProduct!.id, match.existingProduct!.name)}
                                    className="text-[9px] font-bold text-rose-700 dark:text-rose-400 hover:text-rose-300 bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 px-2 py-1 rounded-lg border border-rose-200 dark:border-rose-500/35 flex items-center gap-1 active:scale-95 transition-all cursor-pointer"
                                    title="Delete Combo from Inventory"
                                  >
                                    <Trash2 size={10} />
                                    <span>Delete</span>
                                  </button>
                                </>
                              )}
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                handleAddComboToInventory(
                                  match.brand,
                                  match.primaryModel,
                                  match.comboName,
                                  match.compatibleModels
                                )
                              }
                              className="text-[9px] font-bold text-[#0F1117] bg-[#2DD4BF] hover:bg-[#2DD4BF]/80 px-2.5 py-1 rounded-lg flex items-center gap-1 active:scale-95 transition-all shadow-[0_2px_8px_rgba(45,212,191,0.2)] cursor-pointer"
                            >
                              <PlusCircle size={10} />
                              <span>Add Combo to Stock (स्टॉक में जोड़ें)</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* DYNAMIC ASSET REPOSITORY (MOBILE-OPTIMIZED) */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-2xl">
        <div className="px-3 py-2.5 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center gap-2 bg-slate-100 dark:bg-slate-800">
          <div className="flex items-center gap-2 min-w-0">
            <Database size={12} className="text-blue-600 dark:text-blue-400 shrink-0" />
            <span className="text-[10px] font-mono text-slate-700 dark:text-slate-300 font-bold uppercase tracking-widest truncate">
              {activeSelectedCategory
                ? `${activeSelectedCategory.name}${selectedSubTag !== 'all' ? ` / ${selectedSubTag}` : ''}`
                : 'Active Ledger'}
            </span>
          </div>
          <span className="text-[9px] font-mono text-slate-500 dark:text-slate-400 bg-slate-100/80 dark:bg-[#090D16] px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-800 shrink-0">
            {filteredProducts.length} ASSETS
          </span>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[560px] overflow-y-auto no-scrollbar">
          {filteredProducts.length === 0 ? (
            <div className="p-12 text-center">
              <Search size={20} className="text-gray-700 mx-auto mb-2" />
              <p className="text-gray-600 font-mono text-[9px] uppercase tracking-tighter">No assets registered in this sector</p>
            </div>
          ) : (
            filteredProducts.map((p) => {
              const cat = categories.find((c) => c.key === p.categoryKey);
              const modelsList = parseCompatibleModelsList(p.compatibleModels, p.compatibility);
              const normQuery = searchQuery.trim().toLowerCase();
              const matchedModel = normQuery
                ? modelsList.find((m) => m.toLowerCase().includes(normQuery))
                : undefined;
              const isBoxMatch = !!(normQuery && p.boxCode && p.boxCode.toLowerCase().includes(normQuery));
              const isExpanded = !!expandedCompatIds[p.id];
              const previewLimit = 5;
              const orderedModels = matchedModel
                ? [matchedModel, ...modelsList.filter((m) => m !== matchedModel)]
                : modelsList;
              const visibleModels = isExpanded ? orderedModels : orderedModels.slice(0, previewLimit);
              const hiddenCount = Math.max(0, orderedModels.length - previewLimit);

              return (
                <div key={p.id} className="p-2.5 sm:p-3 hover:bg-[#1D212E]/40 transition-all group border-b border-slate-200 dark:border-slate-800 last:border-0">
                  <div className="flex items-start sm:items-center justify-between gap-2">
                    <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
                      <div 
                        className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center shadow-lg flex-shrink-0 mt-0.5 sm:mt-0"
                        style={{ background: `linear-gradient(135deg, ${cat?.gradientFrom || '#333'}, ${cat?.gradientTo || '#555'})` }}
                      >
                        <CategoryIcon name={cat?.icon || 'Layers'} className="text-white" size={13} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {p.boxCode && (
                            <span
                              className={`text-[9px] font-mono font-extrabold px-1.5 py-0.5 rounded-md border inline-flex items-center gap-1 uppercase shrink-0 ${
                                isBoxMatch
                                  ? 'bg-cyan-400 text-[#0F1117] border-cyan-300 shadow-[0_0_10px_rgba(34,211,238,0.35)]'
                                  : 'bg-cyan-50 dark:bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-200 dark:border-cyan-500/35'
                              }`}
                              title="Box / Rack Code"
                            >
                              <Box size={9} />
                              {p.boxCode}
                            </span>
                          )}
                          <h5 className="text-[11px] sm:text-xs font-bold text-slate-900 dark:text-white truncate max-w-[165px] sm:max-w-[280px] lg:max-w-[400px]">{p.name}</h5>
                          {p.subTag && (
                            <span className="text-[8px] font-mono font-bold bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 px-1.5 py-0.5 rounded border border-amber-200 dark:border-amber-500/35 shrink-0">
                              {p.subTag}
                            </span>
                          )}
                          {p.warrantyMonths && p.warrantyMonths > 0 ? (
                            <span className="text-[8px] font-mono font-bold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-500/35 shrink-0">
                              🛡️ {formatWarrantyDuration(p.warrantyMonths)}
                            </span>
                          ) : null}
                          {p.isFolder && p.brand && (
                            <span className="text-[8px] font-mono font-bold bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 px-1.5 py-0.5 rounded border border-teal-200 dark:border-teal-500/40 uppercase shrink-0">
                              {p.brand}
                            </span>
                          )}
                          {p.glassType && (
                            <span className="text-[8px] font-mono font-semibold bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 px-1.5 py-0.5 rounded border border-indigo-200 dark:border-indigo-500/35 shrink-0">
                              {p.glassType}
                            </span>
                          )}
                          {matchedModel && (
                            <span className="text-[8.5px] font-mono font-bold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-500/35 shrink-0">
                              ✓ Fits: {matchedModel}
                            </span>
                          )}
                          <span className="text-[7px] font-mono bg-slate-100/80 dark:bg-[#090D16] px-1 py-0.5 rounded text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-800 uppercase hidden sm:inline shrink-0">{p.sku}</span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                          <span className="text-[8.5px] font-mono text-blue-600 dark:text-blue-400 font-medium tracking-tight">{cat?.name || 'Unsorted'}</span>
                          <span className="text-gray-700 text-[8px]">•</span>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {(() => {
                              const isFolderCard = Boolean(p.isFolder || p.categoryKey === 'folder');
                              const folderTotalStock =
                                isFolderCard && p.variants && p.variants.length > 0
                                  ? p.variants.reduce((sum, v) => sum + Math.max(0, Number(v.stock) || 0), 0)
                                  : p.quantity;
                              return (
                                <span
                                  className={`text-[8.5px] font-mono font-bold ${
                                    folderTotalStock < 5 ? 'text-amber-500 animate-pulse' : 'text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  {isFolderCard ? `Total: ${folderTotalStock}` : `${p.quantity} IN STOCK`}
                                </span>
                              );
                            })()}
                            {p.defectiveQuantity && p.defectiveQuantity > 0 ? (
                              <span
                                className="text-[8px] text-rose-700 dark:text-rose-300 font-bold font-mono bg-rose-50 dark:bg-rose-500/15 px-1.5 py-0.5 rounded border border-rose-200 dark:border-rose-500/35"
                                title="Defective units swapped under warranty awaiting supplier replacement claim"
                              >
                                {p.defectiveQuantity} Defective / Supplier Claim
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                      <div className="text-right flex flex-col items-end mr-0.5 sm:mr-1">
                        <span className="text-[11px] font-mono font-bold text-teal-700 dark:text-teal-300">₹{Math.round(p.recommendedSellPrice)}</span>
                        {isAdmin && (
                          <span className="text-[8px] font-mono text-slate-500 dark:text-slate-400 tracking-tighter">COST: ₹{Math.round(p.purchaseCost)}</span>
                        )}
                      </div>

                      {canManage && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleOpenRestock(p)}
                            className="bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-400 text-[8.5px] font-bold font-mono px-2 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-500/35 active:scale-95 transition-all flex items-center gap-1 shrink-0 cursor-pointer"
                            title="Restock this product (नया स्टॉक ख़रीदें)"
                          >
                            <PlusCircle size={11} />
                            <span className="hidden sm:inline">RESTOCK</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleEditClick(p)}
                            className="p-1.5 sm:px-2 sm:py-1.5 bg-blue-50 dark:bg-blue-500/15 hover:bg-blue-100 dark:hover:bg-blue-500/25 text-[#8AB4FF] hover:text-slate-900 dark:hover:text-white rounded-lg transition-all active:scale-90 border border-blue-200 dark:border-blue-500/40 flex items-center gap-1 shrink-0 cursor-pointer"
                            title="Edit Product (संपादित करें)"
                          >
                            <Edit3 size={13} />
                            <span className="hidden md:inline text-[9px] font-mono font-bold uppercase">Edit</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteClick(p.id, p.name)}
                            className="p-1.5 sm:px-2 sm:py-1.5 bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 text-rose-700 dark:text-rose-400 hover:text-rose-300 rounded-lg transition-all active:scale-90 border border-rose-200 dark:border-rose-500/35 flex items-center gap-1 shrink-0 cursor-pointer"
                            title="Delete Product (हटाएं)"
                          >
                            <Trash2 size={13} />
                            <span className="hidden md:inline text-[9px] font-mono font-bold uppercase">Del</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* FOLDER BRANDS BREAKDOWN (CALM ZERO STOCK - NO SINGLE-BRAND ALERTS) */}
                  {(p.isFolder || p.categoryKey === 'folder') && p.variants && p.variants.length > 0 && (
                    <div className="mt-2 pl-9 sm:pl-10 flex items-center flex-wrap gap-1.5">
                      {p.variants.map((v, vIdx) => {
                        const brandStock = Math.max(0, Number(v.stock) || 0);
                        return (
                          <span
                            key={vIdx}
                            className={`text-[9px] font-mono px-2 py-0.5 rounded-md border ${
                              brandStock === 0
                                ? 'bg-slate-50 dark:bg-[#090D16]/70 text-slate-400 dark:text-slate-500 border-slate-200/80 dark:border-slate-800/80'
                                : 'bg-slate-100/80 dark:bg-[#090D16] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <span className="font-semibold">{v.quality}:</span> {brandStock}
                            <span className="ml-1 text-teal-700/80 dark:text-teal-300/80">· ₹{Math.round(v.sellingPrice || 0)}</span>
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {/* COMPATIBLE MODELS PREVIEW / EXPANDABLE LIST */}
                  {orderedModels.length > 0 && (
                    <div className="mt-2 pl-9 sm:pl-10 flex items-center flex-wrap gap-1">
                      <span className="text-[8px] font-mono uppercase text-slate-500 dark:text-slate-400 mr-0.5">
                        Fits ({orderedModels.length}):
                      </span>
                      {visibleModels.map((model, idx) => {
                        const isHit = !!(normQuery && model.toLowerCase().includes(normQuery));
                        return (
                          <span
                            key={idx}
                            className={`text-[8.5px] font-mono px-1.5 py-0.5 rounded border ${
                              isHit
                                ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-200 border-emerald-200 dark:border-emerald-500/35 font-bold'
                                : 'bg-slate-100/80 dark:bg-[#090D16] text-slate-700 dark:text-slate-300 border-[#242A3A]'
                            }`}
                          >
                            {model}
                          </span>
                        );
                      })}
                      {hiddenCount > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedCompatIds((prev) => ({
                              ...prev,
                              [p.id]: !prev[p.id]
                            }))
                          }
                          className="text-[8.5px] font-mono font-bold text-cyan-700 dark:text-cyan-400 hover:text-cyan-300 bg-cyan-50 dark:bg-cyan-500/15 hover:bg-cyan-100 dark:hover:bg-cyan-500/25 border border-cyan-200 dark:border-cyan-500/35 px-1.5 py-0.5 rounded inline-flex items-center gap-0.5 cursor-pointer transition-colors"
                        >
                          {isExpanded ? (
                            <>
                              Show less <ChevronUp size={9} />
                            </>
                          ) : (
                            <>
                              +{hiddenCount} more <ChevronDown size={9} />
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
      <BarcodeScannerModal
        isOpen={scannerTarget !== null}
        onClose={() => setScannerTarget(null)}
        onScanSuccess={(code) => {
          if (scannerTarget === 'sku') {
            setProdSku(code.trim().toUpperCase());
          } else {
            setSearchQuery(code.trim());
          }
        }}
        title={scannerTarget === 'sku' ? 'Scan Product Box Barcode (SKU)' : 'Scan Barcode to Find Stock'}
        helperText={
          scannerTarget === 'sku'
            ? 'Captured barcode will fill the product SKU code field.'
            : 'Captured barcode will filter your inventory immediately.'
        }
      />

      {canManage && updateCategory && deleteCategory && (
        <CategoryManagerModal
          isOpen={isCategoryManagerOpen}
          onClose={() => setIsCategoryManagerOpen(false)}
          categories={categories}
          products={products}
          onAddCategory={addNewCategory}
          onUpdateCategory={updateCategory}
          onDeleteCategory={deleteCategory}
          onOpenSubTags={(cat) => {
            setIsCategoryManagerOpen(false);
            setSubTagManagerCatKey(cat.key);
          }}
        />
      )}

      {canManage && addCategorySubTag && renameCategorySubTag && deleteCategorySubTag && (
        <SubTagManagerModal
          category={subTagManagerCategory}
          products={products}
          onClose={() => setSubTagManagerCatKey(null)}
          onAddSubTag={addCategorySubTag}
          onRenameSubTag={renameCategorySubTag}
          onDeleteSubTag={deleteCategorySubTag}
        />
      )}
    </div>
  );
};
