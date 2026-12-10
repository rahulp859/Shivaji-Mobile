import React, { useState, useEffect, useCallback, useRef, Suspense, lazy } from 'react';
import { useStorage } from './hooks/useStorage';
import { useFirebase } from './hooks/useFirebase';
import { DEFAULT_CATEGORIES } from './types';
import { DashboardView } from './components/DashboardView';
import { PinLockModal } from './components/PinLockModal';
import { useAppDialog } from './components/AppDialogProvider';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { LoginScreen } from './components/LoginScreen';

const InventoryView = lazy(() =>
  import('./components/InventoryView').then((m) => ({ default: m.InventoryView }))
);
const HistoryView = lazy(() =>
  import('./components/HistoryView').then((m) => ({ default: m.HistoryView }))
);
const MarketingView = lazy(() =>
  import('./components/MarketingView').then((m) => ({ default: m.MarketingView }))
);
const ServiceHubView = lazy(() =>
  import('./components/ServiceHubView').then((m) => ({ default: m.ServiceHubView }))
);
const AccountsHubView = lazy(() =>
  import('./components/AccountsHubView').then((m) => ({ default: m.AccountsHubView }))
);
const UserManagementModal = lazy(() =>
  import('./components/UserManagementModal').then((m) => ({ default: m.UserManagementModal }))
);
const ShopProfileModal = lazy(() =>
  import('./components/ShopProfileModal').then((m) => ({ default: m.ShopProfileModal }))
);
import { 
  AppUser, 
  getActiveSessionUser, 
  setActiveSessionUser, 
  getStoredSecurityConfig 
} from './services/userService';
import { Product, ZeroTrustRole } from './types';
import { 
  LayoutDashboard, 
  Package, 
  History, 
  Cpu,
  Megaphone,
  LogOut,
  LogIn,
  Database,
  Download,
  Upload,
  RefreshCw,
  Monitor,
  ShieldCheck,
  Lock,
  Users,
  ShieldAlert,
  PlusCircle,
  AlertTriangle,
  Receipt,
  TrendingUp,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  IndianRupee,
  Moon,
  Layers,
  BookOpen,
  Wrench,
  Store
} from 'lucide-react';

// --- MEMOIZED CLOCK COMPONENT TO PREVENT WHOLE-APP RE-RENDERS ---
const StatusBarClock = React.memo(() => {
  const [currentTime, setCurrentTime] = useState<Date>(new Date());
  
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const formattedTime = currentTime.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });

  return <span className="font-semibold text-slate-900 dark:text-white tracking-tight">{formattedTime}</span>;
});

export default function App() {
  const {
    user,
    authRole,
    staffProfile,
    authorizedEmail,
    allowedStaff,
    addAllowedStaff,
    removeAllowedStaff,
    authReady,
    isGoogleAuth,
    authError,
    syncError,
    loading: fbLoading,
    syncCode,
    setSyncCode,
    syncId,
    fbCategories,
    fbCategoriesLoaded,
    fbProducts,
    fbTransactions,
    fbFrpRecords,
    fbKhataParties,
    fbKhataEntries,
    fbShopExpenses,
    fbGallaClosings,
    fbRepairJobs,
    fbShopProfile,
    dbLoaded,
    isOnline,
    fbFromCache,
    fbHasPendingWrites,
    login: fbLogin,
    logout: fbLogout,
    pushLocalToCloud,
    isConfigured
  } = useFirebase();

  const { notify, confirmAction } = useAppDialog();
  const [activeUser, setActiveUser] = useState<AppUser>(() => getActiveSessionUser());
  const [isLocked, setIsLocked] = useState<boolean>(() => {
    const cfg = getStoredSecurityConfig();
    return !!cfg.requirePinOnStartup;
  });
  const [showUserModal, setShowUserModal] = useState<boolean>(false);
  const [showPinLockModal, setShowPinLockModal] = useState<boolean>(false);
  const [showShopProfileModal, setShowShopProfileModal] = useState<boolean>(false);

  // Zero-Trust role enforcement: ONLY verified Owners receive Admin privileges; Staff can NEVER escalate
  const isOwner = authRole === 'owner';
  const isAdmin = isOwner;
  const effectiveUserName = isOwner
    ? activeUser.role === 'admin'
      ? activeUser.name
      : user?.displayName || 'Owner'
    : staffProfile?.name || user?.displayName || authorizedEmail?.split('@')[0] || 'Staff';

  // Ensure Owner-only modals close immediately if session switches to Staff or logs out
  useEffect(() => {
    if (!isOwner) {
      setShowUserModal(false);
      setShowShopProfileModal(false);
      setShowPinLockModal(false);
      setIsLocked(false);
    }
  }, [isOwner]);

  // Inactivity Auto-Lock Timer (Owner-only when authenticated)
  useEffect(() => {
    if (!isGoogleAuth || !user || !isOwner) return;
    const cfg = getStoredSecurityConfig();
    if (!cfg.autoLockMinutes || cfg.autoLockMinutes <= 0) return;

    const timeoutMs = cfg.autoLockMinutes * 60 * 1000;
    let timer: NodeJS.Timeout;

    const resetTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        setIsLocked(true);
      }, timeoutMs);
    };

    const activityEvents = ['mousedown', 'mousemove', 'keydown', 'touchstart', 'scroll'];
    activityEvents.forEach(evt => window.addEventListener(evt, resetTimer, { passive: true }));
    resetTimer();

    return () => {
      clearTimeout(timer);
      activityEvents.forEach(evt => window.removeEventListener(evt, resetTimer));
    };
  }, [isLocked, isGoogleAuth, user, isOwner]);

  const {
    categories,
    products,
    transactions,
    frpRecords,
    khataParties,
    khataEntries,
    shopExpenses,
    gallaClosings,
    repairJobs,
    shopUpiId,
    shopProfile,
    addProduct,
    updateProduct,
    deleteProduct,
    addNewCategory,
    updateCategory,
    deleteCategory,
    addTransaction,
    deleteTransaction,
    clearAllTransactions,
    addFrpRecord,
    updateFrpRecord,
    deleteFrpRecord,
    addKhataParty,
    updateKhataParty,
    deleteKhataParty,
    addKhataEntry,
    deleteKhataEntry,
    recordCreditSaleToKhata,
    addShopExpense,
    deleteShopExpense,
    saveGallaClosing,
    deleteGallaClosing,
    updateShopUpiId,
    updateShopProfile,
    addRepairJob,
    updateRepairJob,
    deleteRepairJob,
    restoreDatabase,
    mergeCloudData,
    isDbInitialized,
    markAsSynced,
    snapshots,
    dbStats,
    createManualSnapshot,
    restoreFromSnapshot,
    removeSnapshot,
    exportLocalBackup,
    exportEncryptedBackup,
    restoreEncryptedBackup,
    checkDbIntegrity
  } = useStorage(
    user,
    fbCategories,
    fbProducts,
    fbTransactions,
    dbLoaded,
    fbFrpRecords,
    fbKhataParties,
    fbKhataEntries,
    fbShopExpenses,
    fbGallaClosings,
    fbRepairJobs,
    fbShopProfile,
    fbCategoriesLoaded,
    authRole
  );

  // --- SAFE NON-DESTRUCTIVE LIVE SHARED-WORKSPACE MERGE (Owner & Staff stay synced in real time) ---
  useEffect(() => {
    if (!user || user.isAnonymous || !authRole) return;
    if (!isDbInitialized || !dbLoaded || fbLoading) return;

    const hasCloudData =
      fbCategories.length > 0 ||
      fbProducts.length > 0 ||
      fbTransactions.length > 0 ||
      (fbFrpRecords && fbFrpRecords.length > 0) ||
      (fbKhataParties && fbKhataParties.length > 0) ||
      (fbKhataEntries && fbKhataEntries.length > 0) ||
      (fbShopExpenses && fbShopExpenses.length > 0) ||
      (fbGallaClosings && fbGallaClosings.length > 0) ||
      (fbRepairJobs && fbRepairJobs.length > 0) ||
      !!fbShopProfile;

    if (hasCloudData) {
      mergeCloudData(
        fbCategories,
        fbProducts,
        fbTransactions,
        fbFrpRecords,
        fbKhataParties,
        fbKhataEntries,
        fbShopExpenses,
        fbGallaClosings,
        fbRepairJobs,
        fbShopProfile
      );
    }
  }, [
    user,
    authRole,
    isDbInitialized,
    dbLoaded,
    fbLoading,
    fbProducts,
    fbCategories,
    fbTransactions,
    fbFrpRecords,
    fbKhataParties,
    fbKhataEntries,
    fbShopExpenses,
    fbGallaClosings,
    fbRepairJobs,
    fbShopProfile,
    mergeCloudData
  ]);

  // --- DISASTER RECOVERY & SAFETY MONITORING (Owner-only after Google Sign-In) ---
  useEffect(() => {
    if (!isGoogleAuth || !user || !isOwner || !isDbInitialized) return;
    let cancelled = false;
    const productsEmpty = products.length === 0;
    const transactionsEmpty = transactions.length === 0;
    
    if (productsEmpty && transactionsEmpty) {
      (async () => {
        try {
          const mirrorStr = sessionStorage.getItem('session_mirror_accessories_products');
          if (!mirrorStr) return;
          const mirrorProducts = JSON.parse(mirrorStr);
          if (!Array.isArray(mirrorProducts) || mirrorProducts.length === 0 || cancelled) return;

          const recover = await confirmAction({
            title: 'Data Recovery Available',
            message: 'Browser storage appears cleared, but a session backup was detected. Restore your products and transactions now?',
            confirmLabel: 'Restore Session Data'
          });
          if (recover && !cancelled) {
            const catStr = sessionStorage.getItem('session_mirror_accessories_categories');
            const txStr = sessionStorage.getItem('session_mirror_accessories_transactions');
            restoreDatabase(
              catStr ? JSON.parse(catStr) : null,
              mirrorProducts,
              txStr ? JSON.parse(txStr) : []
            );
            notify('Session data restored successfully.', 'success');
          }
        } catch (e) {
          console.error("Recovery check failed", e);
        }
      })();
    }
    return () => {
      cancelled = true;
    };
  }, [isGoogleAuth, user, isDbInitialized, products.length, transactions.length, restoreDatabase, confirmAction, notify]);

  // --- VIEW ROUTING TAB ---
  const [activeTab, setActiveTab] = useState<string>('dashboard');

  // --- LIVE STATS FOR TOP UTILITY BAR (Local / IST Calendar Date Safe) ---
  const todayStats = React.useMemo(() => {
    const now = new Date();
    const todayYear = now.getFullYear();
    const todayMonth = now.getMonth();
    const todayDate = now.getDate();

    const todayTx = transactions.filter(t => {
      const rawDate = t.date || (t as any).timestamp;
      if (!rawDate) return false;
      const d = new Date(rawDate);
      if (isNaN(d.getTime())) return false;
      return d.getFullYear() === todayYear && d.getMonth() === todayMonth && d.getDate() === todayDate;
    });
    const salesTx = todayTx.filter(t => t.type === 'sale');
    const totalSales = salesTx.reduce((sum, t) => sum + (t.quantity * t.unitPrice || (t as any).total || 0), 0);
    const billCount = salesTx.length;
    const lowStockCount = products.filter(p => (p.quantity !== undefined ? p.quantity : (p as any).stock || 0) < 5).length;
    return { totalSales, billCount, lowStockCount };
  }, [transactions, products]);

  // --- STATS DURATION FILTER (MONTH/YEAR) FOR FINANCIALS & TOP COCKPIT ---
  const [statsMonth, setStatsMonth] = useState<number>(new Date().getMonth());
  const [statsYear, setStatsYear] = useState<number>(new Date().getFullYear());
  const [statsFilterMode, setStatsFilterMode] = useState<'monthly' | 'all'>('monthly');

  const monthsList = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
  ];

  const handlePrevMonth = () => {
    if (statsMonth === 0) {
      setStatsMonth(11);
      setStatsYear(prev => prev - 1);
    } else {
      setStatsMonth(prev => prev - 1);
    }
    setStatsFilterMode('monthly');
  };

  const handleNextMonth = () => {
    if (statsMonth === 11) {
      setStatsMonth(0);
      setStatsYear(prev => prev + 1);
    } else {
      setStatsMonth(prev => prev + 1);
    }
    setStatsFilterMode('monthly');
  };

  const handlePrevYear = () => {
    setStatsYear(prev => prev - 1);
    setStatsFilterMode('monthly');
  };

  const handleNextYear = () => {
    setStatsYear(prev => prev + 1);
    setStatsFilterMode('monthly');
  };

  const durationStats = React.useMemo(() => {
    const filtered = statsFilterMode === 'all'
      ? transactions
      : transactions.filter(t => {
          const d = new Date(t.date || (t as any).timestamp);
          return d.getMonth() === statsMonth && d.getFullYear() === statsYear;
        });

    const revenue = filtered
      .filter(t => t.type === 'sale')
      .reduce((sum, t) => sum + (t.quantity * t.unitPrice || (t as any).total || 0), 0);

    const netProfit = filtered
      .filter(t => t.type === 'sale')
      .reduce((sum, t) => {
        const prod = products.find(p => p.id === t.productId);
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
              purchaseCost = (t.unitPrice || 0) * 0.65;
            }
          }
        }
        const unitSalePrice = t.unitPrice || (t.quantity ? (t as any).total / t.quantity : 0);
        return sum + ((unitSalePrice - purchaseCost) * t.quantity);
      }, 0);

    const margin = revenue > 0 ? (netProfit / revenue) * 100 : 0;
    return { revenue, netProfit, margin };
  }, [transactions, products, categories, statsMonth, statsYear, statsFilterMode]);

  // --- BENTO HUD DUAL DARK THEME STATE (Obsidian & Slate) ---
  const [themeMode, setThemeMode] = useState<'obsidian' | 'slate'>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('ap_theme_mode');
      if (saved === 'slate' || saved === 'obsidian') return saved;
    }
    return 'obsidian';
  });

  const handleSetTheme = (mode: 'obsidian' | 'slate') => {
    setThemeMode(mode);
    if (typeof window !== 'undefined') {
      localStorage.setItem('ap_theme_mode', mode);
    }
  };

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.add('dark');
    document.documentElement.classList.toggle('theme-slate', themeMode === 'slate');
    document.documentElement.classList.toggle('theme-obsidian', themeMode !== 'slate');
    document.documentElement.style.colorScheme = 'dark';
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', themeMode === 'slate' ? '#0B1120' : '#090D16');
    }
  }, [themeMode]);

  // --- REAL-TIME CLOUD SYNC STATE ---
  const [cloudSyncState, setCloudSyncState] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle');
  const [reconnectTrigger, setReconnectTrigger] = useState<number>(0);
  const autoSyncInFlightRef = useRef<boolean>(false);
  const lastAutoSyncSigRef = useRef<string>('');
  const prevAuthUidRef = useRef<string | null>(null);

  // Trigger automatic scan & sync whenever browser comes back online
  useEffect(() => {
    const handleOnline = () => {
      lastAutoSyncSigRef.current = '';
      setReconnectTrigger((c) => c + 1);
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, []);

  // Reset sync signature whenever the authenticated Google user changes (login/logout)
  useEffect(() => {
    const nextUid = user && !user.isAnonymous ? user.uid : null;
    if (prevAuthUidRef.current !== nextUid) {
      prevAuthUidRef.current = nextUid;
      lastAutoSyncSigRef.current = '';
    }
  }, [user]);

  // --- AUTOMATIC SCAN & SYNC ON LOGIN OR RECONNECT ---
  useEffect(() => {
    if (!user || user.isAnonymous || !authRole || !isDbInitialized || !dbLoaded || fbLoading || !isOnline) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    if (autoSyncInFlightRef.current) return;

    const toMs = (v?: string) => {
      if (!v) return 0;
      const ms = Date.parse(v);
      return Number.isFinite(ms) ? ms : 0;
    };

    const fbCatMap = new Map<string, (typeof fbCategories)[number]>();
    fbCategories.forEach((c) => fbCatMap.set(c.key, c));
    const missingOrModifiedCategories = categories.filter((c) => {
      const fc = fbCatMap.get(c.key);
      if (!fc) return true;
      return (
        fc.name !== c.name ||
        fc.icon !== c.icon ||
        fc.gradientFrom !== c.gradientFrom ||
        fc.gradientTo !== c.gradientTo
      );
    });

    const fbProdMap = new Map<string, (typeof fbProducts)[number]>();
    fbProducts.forEach((p) => fbProdMap.set(p.id, p));
    const missingOrModifiedProducts = products.filter((p) => {
      const fp = fbProdMap.get(p.id);
      if (!fp) return true;
      const localTs = toMs(p.lastUpdated);
      const cloudTs = toMs(fp.lastUpdated);
      if (localTs > cloudTs) return true;
      if (localTs === cloudTs) {
        return (
          fp.quantity !== p.quantity ||
          fp.purchaseCost !== p.purchaseCost ||
          fp.recommendedSellPrice !== p.recommendedSellPrice ||
          fp.name !== p.name ||
          fp.categoryKey !== p.categoryKey
        );
      }
      return false;
    });

    const fbTxIds = new Set(fbTransactions.map((t) => t.id));
    const missingTransactions = transactions.filter((t) => !fbTxIds.has(t.id));

    const fbFrpMap = new Map<string, (typeof frpRecords)[number]>();
    (fbFrpRecords || []).forEach((r) => fbFrpMap.set(r.id, r));
    const missingFrpRecords = frpRecords.filter((r) => {
      const fr = fbFrpMap.get(r.id);
      if (!fr) return true;
      return (
        fr.paymentMode !== r.paymentMode ||
        fr.charge !== r.charge ||
        fr.status !== r.status ||
        fr.customerName !== r.customerName ||
        fr.workType !== r.workType ||
        (fr.technicianNotes || '') !== (r.technicianNotes || '')
      );
    });

    const fbPartyMap = new Map<string, (typeof khataParties)[number]>();
    (fbKhataParties || []).forEach((p) => fbPartyMap.set(p.id, p));
    const missingOrModifiedKhataParties = khataParties.filter((p) => {
      const fp = fbPartyMap.get(p.id);
      return !fp || toMs(p.updatedAt) > toMs(fp.updatedAt);
    });

    const fbEntryIds = new Set((fbKhataEntries || []).map((e) => e.id));
    const missingKhataEntries = khataEntries.filter((e) => !fbEntryIds.has(e.id));

    const fbExpIds = new Set((fbShopExpenses || []).map((e) => e.id));
    const missingShopExpenses = shopExpenses.filter((e) => !fbExpIds.has(e.id));

    const fbGallaMap = new Map<string, (typeof gallaClosings)[number]>();
    (fbGallaClosings || []).forEach((g) => fbGallaMap.set(g.id, g));
    const missingOrModifiedGallaClosings = gallaClosings.filter((g) => {
      const fg = fbGallaMap.get(g.id);
      return !fg || toMs(g.closedAt) > toMs(fg.closedAt);
    });

    const fbJobMap = new Map<string, (typeof repairJobs)[number]>();
    (fbRepairJobs || []).forEach((j) => fbJobMap.set(j.id, j));
    const missingOrModifiedRepairJobs = repairJobs.filter((j) => {
      const fj = fbJobMap.get(j.id);
      return !fj || toMs(j.updatedAt || j.createdAt) > toMs(fj.updatedAt || fj.createdAt);
    });

    const needsProfileSync =
      isOwner &&
      !!shopProfile?.shopName?.trim() &&
      (!fbShopProfile ||
        fbShopProfile.shopName !== shopProfile.shopName ||
        fbShopProfile.upiId !== shopProfile.upiId ||
        fbShopProfile.phone !== shopProfile.phone ||
        fbShopProfile.address !== shopProfile.address);

    const totalPending =
      missingOrModifiedCategories.length +
      missingOrModifiedProducts.length +
      missingTransactions.length +
      missingFrpRecords.length +
      missingOrModifiedKhataParties.length +
      missingKhataEntries.length +
      missingShopExpenses.length +
      missingOrModifiedGallaClosings.length +
      missingOrModifiedRepairJobs.length +
      (needsProfileSync ? 1 : 0);

    if (totalPending === 0) return;

    const diffSig = [
      user.uid,
      reconnectTrigger,
      missingOrModifiedCategories.map((c) => c.key).join(','),
      missingOrModifiedProducts.map((p) => `${p.id}:${p.lastUpdated}`).join(','),
      missingTransactions.map((t) => t.id).join(','),
      missingFrpRecords.map((r) => r.id).join(','),
      missingOrModifiedKhataParties.map((p) => `${p.id}:${p.updatedAt}`).join(','),
      missingKhataEntries.map((e) => e.id).join(','),
      missingShopExpenses.map((e) => e.id).join(','),
      missingOrModifiedGallaClosings.map((g) => `${g.id}:${g.closedAt}`).join(','),
      missingOrModifiedRepairJobs.map((j) => `${j.id}:${j.updatedAt}`).join(','),
      needsProfileSync ? shopProfile.shopName : ''
    ].join('|');

    if (lastAutoSyncSigRef.current === diffSig) return;
    lastAutoSyncSigRef.current = diffSig;
    autoSyncInFlightRef.current = true;

    (async () => {
      try {
        setCloudSyncState('syncing');
        const result = await pushLocalToCloud(
          missingOrModifiedCategories,
          missingOrModifiedProducts,
          missingTransactions,
          missingFrpRecords,
          missingOrModifiedKhataParties,
          missingKhataEntries,
          missingShopExpenses,
          missingOrModifiedGallaClosings,
          missingOrModifiedRepairJobs,
          needsProfileSync ? shopProfile : undefined
        );
        if (result && result.failedCollections.length > 0) {
          setCloudSyncState('error');
        } else {
          markAsSynced();
          setCloudSyncState('synced');
          setTimeout(() => setCloudSyncState('idle'), 2000);
        }
      } catch (err) {
        console.warn('Automatic offline-to-cloud scan & sync deferred:', err);
        lastAutoSyncSigRef.current = '';
        setCloudSyncState('error');
      } finally {
        autoSyncInFlightRef.current = false;
      }
    })();
  }, [
    user,
    isDbInitialized,
    dbLoaded,
    fbLoading,
    isOnline,
    reconnectTrigger,
    categories,
    products,
    transactions,
    frpRecords,
    khataParties,
    khataEntries,
    shopExpenses,
    gallaClosings,
    repairJobs,
    shopProfile,
    fbCategories,
    fbProducts,
    fbTransactions,
    fbFrpRecords,
    fbKhataParties,
    fbKhataEntries,
    fbShopExpenses,
    fbGallaClosings,
    fbRepairJobs,
    fbShopProfile,
    pushLocalToCloud,
    markAsSynced
  ]);

  const handleLoginClick = async (selectedRole: ZeroTrustRole = 'owner') => {
    if (!isConfigured) {
      return;
    }
    await fbLogin(selectedRole);
  };

  const handleManualCloudSync = async () => {
    if (!isGoogleAuth || !user) {
      await handleLoginClick('owner');
      return;
    }
    try {
      setCloudSyncState('syncing');
      const result = await pushLocalToCloud(
        categories,
        products,
        transactions,
        frpRecords,
        khataParties,
        khataEntries,
        shopExpenses,
        gallaClosings,
        repairJobs,
        isOwner ? shopProfile : undefined
      );
      if (result && result.failedCollections.length > 0) {
        setCloudSyncState('error');
        notify(result.errorMessage || `Firebase sync blocked on: ${result.failedCollections.join(', ')}`, 'error');
      } else {
        markAsSynced();
        setCloudSyncState('synced');
        notify(
          result && result.pushedCount > 0
            ? `Firebase Cloud Sync Complete (${result.pushedCount} records synced)`
            : 'All records are already synced with Firebase Cloud.',
          'success'
        );
        setTimeout(() => setCloudSyncState('idle'), 2500);
      }
    } catch (err: any) {
      setCloudSyncState('error');
      notify(err?.message || 'Firebase cloud sync failed.', 'error');
    }
  };

  // --- CROSS-VIEW RESTOCK STATE ---
  const [selectedProductForEdit, setSelectedProductForEdit] = useState<Product | null>(null);

  // --- FAST ACTION: REDIRECT DIRECTLY TO QUICK SALES TERMINAL ---
  const handleOpenNewBill = () => {
    setActiveTab('dashboard');
    setTimeout(() => {
      const section = document.getElementById('quick-sales-terminal-section');
      if (section) {
        section.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      const searchInput = document.getElementById('pos-terminal-search-input') as HTMLInputElement;
      if (searchInput) {
        searchInput.focus();
        searchInput.select?.();
      }
    }, 80);
  };

  // Keyboard shortcut F2 to quickly open and focus POS billing (only when authenticated)
  useEffect(() => {
    if (!isGoogleAuth || !user) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        handleOpenNewBill();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isGoogleAuth, user]);

  const clearSelectedProductForEdit = () => {
    setSelectedProductForEdit(null);
  };

  // --- PORTABILITY EXPORT & IMPORT BACKUP SYSTEM ---
  const handleExportBackup = () => {
    try {
      const backupData = {
        app: "AccessoryPro",
        version: "2.8.0",
        timestamp: new Date().toISOString(),
        categories,
        products,
        transactions,
        frpRecords,
        khataParties,
        khataEntries,
        shopExpenses,
        gallaClosings,
        repairJobs,
        shopProfile
      };
      const jsonString = `data:text/json;charset=utf-8,${encodeURIComponent(
        JSON.stringify(backupData, null, 2)
      )}`;
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute("href", jsonString);
      downloadAnchor.setAttribute("download", `ShivajiMobile_Full_Backup_${new Date().toISOString().slice(0,10)}.json`);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
      
      notify("Complete shop backup JSON exported successfully! (सफलतापूर्वक बैकअप फ़ाइल डाउनलोड हो गई)", 'success');
    } catch {
      notify("Backup export failed.", 'error');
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
        
        if (backup && (backup.products || backup.transactions || backup.categories || backup.frpRecords || backup.khataParties || backup.repairJobs)) {
          restoreDatabase(
            backup.categories || [],
            backup.products || [],
            backup.transactions || [],
            backup.frpRecords || [],
            backup.khataParties || [],
            backup.khataEntries || [],
            backup.shopExpenses || [],
            backup.gallaClosings || [],
            backup.repairJobs || [],
            backup.shopProfile || null
          );
          notify("System restored successfully from JSON backup! (बैकअप से पूरा डेटा रीस्टोर हो गया)", 'success');
        } else {
          notify("Invalid backup file format! (गलत बैकअप फाइल फॉर्मेट है)", 'error');
        }
      } catch {
        notify("Failed to parse backup file! Check if the JSON is valid.", 'error');
      }
    };
    reader.readAsText(file);
  };

  // --- STRICT ZERO-TRUST GOOGLE SIGN-IN AUTH GATE ---
  // Hide Dashboard, Inventory, Khata, Repairs, Ledger, Marketing, and all shop data until verified Owner or active Staff logs in
  if (!authReady || !isGoogleAuth || !user || !authRole) {
    return (
      <LoginScreen
        isVerifying={!authReady}
        onLogin={handleLoginClick}
        authError={authError}
        isConfigured={isConfigured}
        isOnline={isOnline}
      />
    );
  }

  return (
    <div className={`min-h-screen w-full max-w-full overflow-x-hidden ${themeMode === 'slate' ? 'theme-slate' : 'theme-obsidian'} bg-[#090D16] dark:bg-[#090D16] text-slate-100 flex flex-col selection:bg-blue-600/20 relative font-sans transition-colors duration-200`}>
      {/* Subtle Ambient Background */}
      <div className="fixed top-0 left-0 w-full h-full bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-blue-100/40 via-slate-50 to-slate-50 dark:from-[#111827]/70 dark:via-[#090D16] dark:to-[#090D16] pointer-events-none -z-10"></div>
      
      {/* ========================================================= */}
      {/* UNIFIED RESPONSIVE HEADER & TOP NAVIGATION */}
      {/* ========================================================= */}
      <header className="sticky top-0 w-full bg-white/95 dark:bg-[#111827]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 z-40 flex flex-col shadow-xs dark:shadow-lg select-none">
        <div className="w-full px-2.5 sm:px-4 lg:px-5 2xl:px-8 py-2 flex items-center justify-between gap-1.5 sm:gap-2 min-w-0">
          {/* Logo / Branding */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 shrink-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 2xl:w-10 2xl:h-10 shrink-0 bg-slate-900 border border-orange-500/40 rounded-full flex items-center justify-center p-0.5 shadow-sm overflow-hidden">
              <img 
                src="./logo.png" 
                alt="Shivaji Mobile Logo" 
                className="w-full h-full object-contain" 
                referrerPolicy="no-referrer"
              />
            </div>
            <div className="min-w-0">
              <h1 className="text-[11px] min-[375px]:text-xs sm:text-sm font-display font-black text-slate-900 dark:text-white tracking-wide uppercase flex items-center gap-0.5 whitespace-nowrap truncate max-w-[130px] sm:max-w-[165px] 2xl:max-w-[200px]">
                {shopProfile.shopName.toUpperCase() === 'SHIVAJI MOBILE' ? (
                  <>
                    SHIVAJI<span className="text-orange-600 dark:text-orange-500">MOBILE</span>
                  </>
                ) : (
                  shopProfile.shopName
                )}
              </h1>
              <p className="text-[9px] font-mono text-slate-500 dark:text-slate-400 uppercase tracking-widest font-bold hidden sm:block xl:hidden 2xl:block truncate max-w-[190px]">
                {shopProfile.tagline || 'Repair • Accessories • Software'}
              </p>
            </div>
          </div>

          {/* Center Tabs: Shown on desktop (xl+), tablets & mobile use bottom floating dock */}
          <nav className="hidden xl:flex items-center gap-0.5 2xl:gap-1 bg-slate-100 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 p-1 rounded-xl shrink-0">
            {/* TAB 1: DASHBOARD */}
            <button
              onClick={() => setActiveTab('dashboard')}
              className={`flex items-center gap-1.5 2xl:gap-2 py-1.5 px-2.5 2xl:px-3.5 rounded-lg transition-all active:scale-[0.95] cursor-pointer whitespace-nowrap ${
                activeTab === 'dashboard' 
                  ? 'bg-blue-600 text-white font-bold shadow-xs' 
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-white/70 dark:hover:bg-slate-800/60'
              }`}
            >
              <LayoutDashboard size={13} className="shrink-0" />
              <span className="text-[11px] 2xl:text-xs font-mono uppercase tracking-wider">Dashboard</span>
            </button>

            {/* TAB 2: INVENTORY */}
            <button
              onClick={() => setActiveTab('inventory')}
              className={`flex items-center gap-1.5 2xl:gap-2 py-1.5 px-2.5 2xl:px-3.5 rounded-lg transition-all active:scale-[0.95] cursor-pointer whitespace-nowrap ${
                activeTab === 'inventory' 
                  ? 'bg-blue-600 text-white font-bold shadow-xs' 
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-white/70 dark:hover:bg-slate-800/60'
              }`}
            >
              <Package size={13} className="shrink-0" />
              <span className="text-[11px] 2xl:text-xs font-mono uppercase tracking-wider">Inventory</span>
            </button>

            {/* TAB 3: KHATA & GALLA */}
            <button
              onClick={() => setActiveTab('khata')}
              className={`flex items-center gap-1.5 py-1.5 px-2.5 2xl:px-3.5 rounded-lg transition-all active:scale-[0.95] cursor-pointer whitespace-nowrap ${
                activeTab === 'khata'
                  ? 'bg-blue-600 text-white font-bold shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-white/70 dark:hover:bg-slate-800/60'
              }`}
            >
              <BookOpen size={13} className="shrink-0" />
              <span className="text-[11px] 2xl:text-xs font-mono uppercase tracking-wider">Khata</span>
            </button>

            {/* TAB 4: REPAIRS & SOFTWARE */}
            <button
              onClick={() => setActiveTab('frp')}
              className={`flex items-center gap-1.5 py-1.5 px-2.5 2xl:px-3.5 rounded-lg transition-all active:scale-[0.95] cursor-pointer relative whitespace-nowrap ${
                activeTab === 'frp' 
                  ? 'bg-gradient-to-r from-teal-600 to-sky-600 text-white font-extrabold shadow-xs' 
                  : 'text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-500/10'
              }`}
            >
              <Wrench size={13} className={`shrink-0 ${activeTab === 'frp' ? 'text-white' : 'text-teal-600 dark:text-teal-400'}`} />
              <span className="text-[11px] 2xl:text-xs font-mono uppercase tracking-wider">Repairs</span>
              <span className={`text-[9px] font-mono px-1.5 py-0.2 rounded-full font-bold tabular-nums ${
                activeTab === 'frp' ? 'bg-white/20 text-white' : 'bg-teal-100 text-teal-800 dark:bg-teal-500/20 dark:text-teal-300'
              }`}>
                {repairJobs.filter((j) => j.status !== 'Delivered' && j.status !== 'Cancelled').length + frpRecords.length}
              </span>
            </button>

            {/* TAB 5: LEDGER */}
            <button
              onClick={() => setActiveTab('history')}
              className={`flex items-center gap-1.5 2xl:gap-2 py-1.5 px-2.5 2xl:px-3.5 rounded-lg transition-all active:scale-[0.95] cursor-pointer whitespace-nowrap ${
                activeTab === 'history' 
                  ? 'bg-blue-600 text-white font-bold shadow-xs' 
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-white/70 dark:hover:bg-slate-800/60'
              }`}
            >
              <History size={13} className="shrink-0" />
              <span className="text-[11px] 2xl:text-xs font-mono uppercase tracking-wider">Ledger</span>
            </button>

            {/* TAB 6: MARKETING */}
            <button
              onClick={() => setActiveTab('marketing')}
              className={`flex items-center gap-1.5 2xl:gap-2 py-1.5 px-2.5 2xl:px-3.5 rounded-lg transition-all active:scale-[0.95] cursor-pointer whitespace-nowrap ${
                activeTab === 'marketing' 
                  ? 'bg-blue-600 text-white font-bold shadow-xs' 
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-white/70 dark:hover:bg-slate-800/60'
              }`}
            >
              <Megaphone size={13} className="shrink-0" />
              <span className="text-[11px] 2xl:text-xs font-mono uppercase tracking-wider">Marketing</span>
            </button>
          </nav>

          {/* Right Actions (Auth, Owner/Lock, and Desktop Sync/Theme Tools) */}
          <div className="flex items-center gap-1.5 2xl:gap-2 shrink-0">
            {/* Live Offline-First / Cloud Sync Status Badge (uses navigator.onLine + Firestore fromCache & hasPendingWrites) */}
            {(() => {
              const hasSyncError = cloudSyncState === 'error' || !!syncError;
              const isPendingUpload = isOnline && isGoogleAuth && (fbHasPendingWrites || cloudSyncState === 'syncing');
              const isOnlineSynced = isOnline && isGoogleAuth && !fbFromCache && !fbHasPendingWrites && !hasSyncError;

              const dotColor =
                hasSyncError
                  ? 'bg-rose-500'
                  : isOnlineSynced
                  ? 'bg-emerald-500'
                  : isPendingUpload
                  ? 'bg-sky-500'
                  : 'bg-amber-500';

              const badgeStyle =
                hasSyncError
                  ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100 dark:bg-rose-500/10 dark:text-rose-300 dark:border-rose-500/35 dark:hover:bg-rose-500/20'
                  : isOnlineSynced
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30 dark:hover:bg-emerald-500/20'
                  : isPendingUpload
                  ? 'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100 dark:bg-sky-500/10 dark:text-sky-300 dark:border-sky-500/35 dark:hover:bg-sky-500/20'
                  : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/35 dark:hover:bg-amber-500/20';

              const desktopLabel =
                hasSyncError
                  ? 'Sync Error (Tap to Retry)'
                  : !isOnline
                  ? 'Offline Mode (Saved Locally)'
                  : !isGoogleAuth
                  ? 'Offline Mode (Saved Locally)'
                  : isPendingUpload
                  ? 'Syncing to Cloud...'
                  : fbFromCache
                  ? 'Offline Cache (Saved Locally)'
                  : 'Online & Synced';

              const mobileLabel =
                hasSyncError
                  ? 'Sync Err'
                  : !isOnline || !isGoogleAuth
                  ? 'Offline'
                  : isPendingUpload
                  ? 'Syncing'
                  : fbFromCache
                  ? 'Cached'
                  : 'Synced';

              const tooltipText = hasSyncError
                ? syncError || 'Firebase Cloud Sync Error — Click to retry'
                : !isOnline
                ? 'Offline Mode — Changes are saved locally in IndexedDB and will auto-sync when internet returns'
                : !isGoogleAuth
                ? 'Saved Locally — Sign in with Google to sync automatically to Firebase'
                : isPendingUpload
                ? 'Syncing queued local changes to Cloud Firestore...'
                : fbFromCache
                ? 'Showing offline cache — waiting for Cloud Firestore confirmation (Click to sync now)'
                : 'Online & Synced with Cloud Firestore (Click to force full sync)';

              return (
                <button
                  type="button"
                  onClick={handleManualCloudSync}
                  disabled={cloudSyncState === 'syncing'}
                  className={`flex items-center gap-1.5 px-2 2xl:px-2.5 py-1 border rounded-lg transition-colors cursor-pointer shrink-0 whitespace-nowrap ${badgeStyle}`}
                  title={tooltipText}
                >
                  <span className="relative flex h-1.5 w-1.5 shrink-0">
                    {(isOnlineSynced || isPendingUpload) && (
                      <span className={`animate-ping absolute inline-flex h-full w-full rounded-full ${dotColor} opacity-75`}></span>
                    )}
                    <span className={`relative inline-flex rounded-full h-1.5 w-1.5 ${dotColor}`}></span>
                  </span>
                  <span className="text-[9px] font-mono font-bold tracking-wider uppercase">
                    <span className="hidden lg:inline">{desktopLabel}</span>
                    <span className="lg:hidden">{mobileLabel}</span>
                  </span>
                </button>
              );
            })()}

            {/* PWA Install Button (Auto-hides when installed) */}
            <div className="hidden sm:flex shrink-0">
              <PWAInstallButton />
            </div>

            {/* Shop Profile Settings & JSON Import (Admin-only) */}
            {isAdmin && (
              <div className="hidden sm:flex items-center gap-1 bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 p-1 rounded-lg text-slate-600 dark:text-slate-300 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowShopProfileModal(true)}
                  className="p-0.5 hover:bg-white dark:hover:bg-slate-700 rounded hover:text-blue-600 dark:hover:text-teal-300 transition-colors cursor-pointer"
                  title="Shop Profile & Receipt Settings (Name, Address, Phone, GSTIN, UPI, Instagram)"
                >
                  <Store size={13} />
                </button>
                <span className="w-px h-3 bg-slate-300 dark:bg-slate-700" />
                <label className="p-0.5 hover:bg-white dark:hover:bg-slate-700 rounded hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer" title="Import JSON backup (Admin only)">
                  <Upload size={12} />
                  <input type="file" accept=".json" onChange={handleImportBackup} className="hidden" />
                </label>
              </div>
            )}

            {/* DUAL DARK THEME TOGGLE (Obsidian vs Slate) */}
            <div className="hidden sm:flex items-center bg-[#090D16] border border-slate-800 p-0.5 rounded-lg text-xs font-mono select-none shrink-0" title="Switch Theme: Dark (Obsidian) vs Slate">
              <button
                type="button"
                onClick={() => handleSetTheme('obsidian')}
                className={`flex items-center gap-1 px-1.5 2xl:px-2 py-0.5 rounded-md transition-all cursor-pointer text-[10px] ${
                  themeMode === 'obsidian'
                    ? 'bg-black text-cyan-300 font-bold shadow-xs border border-cyan-500/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Obsidian Dark Theme"
              >
                <Moon size={11} className={themeMode === 'obsidian' ? 'text-cyan-400' : 'text-slate-400'} />
                <span className="hidden 2xl:inline">Obsidian</span>
              </button>
              <button
                type="button"
                onClick={() => handleSetTheme('slate')}
                className={`flex items-center gap-1 px-1.5 2xl:px-2 py-0.5 rounded-md transition-all cursor-pointer text-[10px] ${
                  themeMode === 'slate'
                    ? 'bg-[#1E293B] text-sky-300 font-bold shadow-xs border border-sky-400/50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Slate Navy Theme"
              >
                <Layers size={11} className={themeMode === 'slate' ? 'text-sky-300' : 'text-slate-400'} />
                <span className="hidden 2xl:inline">Slate</span>
              </button>
            </div>

            {/* User Session Info (Google Login / Logout — never clips on laptop or mobile) */}
            {isGoogleAuth && user ? (
              <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800/80 px-1.5 sm:px-2 py-1 border border-slate-200 dark:border-slate-700 rounded-xl shrink-0">
                <div className="hidden 2xl:flex flex-col text-right">
                  <span className="text-[10px] font-bold text-slate-900 dark:text-white uppercase truncate max-w-[96px] block">
                    {effectiveUserName}
                  </span>
                  <span className="text-[7px] font-mono text-emerald-700 dark:text-teal-300 uppercase block tracking-wider font-bold">
                    {isOwner ? 'Owner • Synced' : 'Staff • Synced'}
                  </span>
                </div>
                <button 
                  onClick={async () => {
                    const ok = await confirmAction({
                      title: 'Sign Out of Shivaji Mobile?',
                      message: 'You will be returned to the login screen and will need Google Sign-In to access the shop terminal again.',
                      confirmLabel: 'Sign Out',
                      destructive: true
                    });
                    if (ok) fbLogout();
                  }}
                  className="flex items-center gap-1 px-1.5 sm:px-2 py-1 bg-white dark:bg-[#090D16] hover:bg-rose-50 dark:hover:bg-rose-500/10 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 transition-all cursor-pointer whitespace-nowrap"
                  title={`Logged in as ${authorizedEmail || user.email || effectiveUserName} — Click to Logout`}
                >
                  <LogOut size={12} className="shrink-0" />
                  <span className="text-[10px] font-mono font-bold uppercase 2xl:hidden">Logout</span>
                </button>
              </div>
            ) : (
              <button
                onClick={() => handleLoginClick('owner')}
                className="text-[10px] font-mono font-bold bg-blue-600 hover:bg-blue-700 px-2 sm:px-2.5 py-1.5 rounded-xl text-white transition-colors flex items-center gap-1 active:scale-95 cursor-pointer shrink-0 whitespace-nowrap"
                title="Sign in with Google Account"
              >
                <LogIn size={12} className="shrink-0" />
                <span className="hidden 2xl:inline">GOOGLE</span>
                <span>LOGIN</span>
              </button>
            )}

            {/* Owner Mode Settings Cockpit (Owner-only) vs Read-Only Staff Badge */}
            {isOwner ? (
              <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 p-0.5 sm:p-1 rounded-xl shrink-0">
                <button
                  onClick={() => setShowUserModal(true)}
                  className="flex items-center gap-1 px-1.5 sm:px-2 py-1 rounded-lg text-[10px] sm:text-[11px] font-mono font-bold transition-all cursor-pointer whitespace-nowrap bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/40 dark:hover:bg-orange-500/25"
                  title="Owner Mode Settings — Manage Staff Gmail Access & Security"
                >
                  <span className="leading-none">👑</span>
                  <span className="truncate max-w-[48px] min-[390px]:max-w-[64px] 2xl:max-w-[90px]">Owner</span>
                </button>

                <button
                  onClick={() => setIsLocked(true)}
                  className="p-1 sm:p-1.5 text-slate-600 dark:text-slate-400 hover:text-amber-700 dark:hover:text-orange-400 hover:bg-white dark:hover:bg-slate-700 rounded-lg transition-colors cursor-pointer shrink-0"
                  title="Lock Counter Screen"
                >
                  <Lock size={12} className="sm:w-[13px] sm:h-[13px]" />
                </button>
              </div>
            ) : (
              <div
                className="flex items-center gap-1 bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/40 px-2 py-1 rounded-xl text-[10px] sm:text-[11px] font-mono font-bold shrink-0 whitespace-nowrap"
                title={`Signed in as Staff (${authorizedEmail || user?.email || ''})`}
              >
                <span className="leading-none">👤</span>
                <span className="truncate max-w-[56px] min-[390px]:max-w-[76px] 2xl:max-w-[110px]">
                  {effectiveUserName.split(' ')[0]}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Mobile Secondary Utility Bar (Sync + Light/Dark Theme Toggle — prevents top bar horizontal overflow) */}
        <div className="sm:hidden w-full border-t border-slate-200 dark:border-slate-800 px-2.5 py-1.5 flex items-center justify-between gap-2 bg-slate-50/95 dark:bg-[#090D16]/95">
          {/* Mobile Cloud Sync Status */}
          <button
            type="button"
            onClick={handleManualCloudSync}
            disabled={cloudSyncState === 'syncing'}
            className="flex items-center gap-1.5 bg-white dark:bg-[#111827] px-2 py-1 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-700 dark:text-slate-300 min-w-0 cursor-pointer shadow-2xs"
            title={isGoogleAuth ? "Tap to sync local database to Google Cloud" : "Sign in with Google for multi-device cloud sync"}
          >
            <span className="relative flex h-1.5 w-1.5 shrink-0">
              {isGoogleAuth && (
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75"></span>
              )}
              <span className={`relative inline-flex rounded-full h-1.5 w-1.5 ${
                cloudSyncState === 'error' || !!syncError
                  ? 'bg-rose-500'
                  : isGoogleAuth
                  ? 'bg-emerald-500'
                  : 'bg-amber-500'
              }`}></span>
            </span>
            <span className={`text-[9px] font-mono font-bold tracking-wider uppercase truncate ${
              cloudSyncState === 'error' || !!syncError
                ? 'text-rose-700 dark:text-rose-400'
                : isGoogleAuth
                ? 'text-emerald-700 dark:text-emerald-300'
                : 'text-amber-700 dark:text-amber-300'
            }`}>
              {cloudSyncState === 'syncing'
                ? 'SYNCING...'
                : cloudSyncState === 'error' || !!syncError
                ? 'SYNC ERR (TAP)'
                : cloudSyncState === 'synced'
                ? 'SYNCED ✓'
                : isGoogleAuth
                ? `CLOUD: ${user?.displayName?.split(' ')[0] || 'LIVE'}`
                : 'LOCAL MODE'}
            </span>
          </button>

          {/* Mobile Quick Actions: Shop Profile + Install App + Light/Dark Switcher */}
          <div className="flex items-center gap-1.5 shrink-0">
            <PWAInstallButton compact />
            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowShopProfileModal(true)}
                className="p-1.5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-teal-300 transition-colors cursor-pointer"
                title="Shop Profile & Receipt Settings"
              >
                <Store size={12} />
              </button>
            )}
            <div className="flex items-center bg-[#111827] border border-slate-800 p-0.5 rounded-lg text-xs font-mono select-none shrink-0" title="Switch Theme: Obsidian vs Slate">
              <button
                type="button"
                onClick={() => handleSetTheme('obsidian')}
                className={`flex items-center gap-1 px-2 py-0.5 rounded-md transition-all cursor-pointer text-[10px] ${
                  themeMode === 'obsidian'
                    ? 'bg-black text-cyan-300 font-bold shadow-xs border border-cyan-500/40'
                    : 'text-slate-400'
                }`}
              >
                <Moon size={10} className={themeMode === 'obsidian' ? 'text-cyan-400' : 'text-slate-400'} />
                <span>Obsidian</span>
              </button>
              <button
                type="button"
                onClick={() => handleSetTheme('slate')}
                className={`flex items-center gap-1 px-2 py-0.5 rounded-md transition-all cursor-pointer text-[10px] ${
                  themeMode === 'slate'
                    ? 'bg-[#1E293B] text-sky-300 font-bold shadow-xs border border-sky-400/50'
                    : 'text-slate-400'
                }`}
              >
                <Layers size={10} className={themeMode === 'slate' ? 'text-sky-300' : 'text-slate-400'} />
                <span>Slate</span>
              </button>
            </div>
          </div>
        </div>
        <OfflineIndicator />
      </header>

      {/* ========================================================= */}
      {/* MAIN CONTENT WORKSPACE AREA (Expanded Desktop Canvas) */}
      {/* ========================================================= */}
      <div className="flex-1 flex flex-col min-w-0 max-w-none w-full px-2.5 sm:px-6 md:px-8 lg:px-10 py-2.5 sm:py-4">

        {/* Slim Unified Telemetry Strip (Crisp Commercial Light & Matte Dark) */}
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl px-3 sm:px-4 py-2 mb-2.5 shadow-xs dark:shadow-none">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-1.5 lg:gap-3">
            {/* Group 1: Today Sales + Low Stock + Mobile Clock */}
            <div className="flex items-center justify-between lg:justify-start gap-2 sm:gap-3 min-w-0">
              <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                {/* Today Sales */}
                <button
                  type="button"
                  onClick={() => setActiveTab('history')}
                  className="flex items-center gap-1.5 text-[11px] font-mono hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors cursor-pointer shrink-0 group"
                  title="View today's bills history (IST)"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase tracking-wide group-hover:text-slate-800 dark:group-hover:text-slate-200">Today</span>
                  <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                    {isAdmin ? `₹${todayStats.totalSales.toLocaleString('en-IN')}` : `${todayStats.billCount} Bills`}
                  </span>
                  {isAdmin && (
                    <span className="text-[9px] text-emerald-700 dark:text-emerald-400 font-semibold">
                      ({todayStats.billCount}b)
                    </span>
                  )}
                </button>

                <span className="h-3.5 w-px bg-slate-200 dark:bg-slate-800 shrink-0" />

                {/* Low Stock */}
                <button
                  type="button"
                  onClick={() => setActiveTab('inventory')}
                  className={`flex items-center gap-1 text-[11px] font-mono transition-colors cursor-pointer shrink-0 ${
                    todayStats.lowStockCount > 0 ? 'text-amber-700 dark:text-amber-300 hover:text-amber-900 dark:hover:text-amber-200' : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                  title="View low stock items in Inventory"
                >
                  <AlertTriangle size={11} className={todayStats.lowStockCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400 dark:text-slate-500'} />
                  <span className="text-[10px] uppercase tracking-wide">Low</span>
                  <span className={`font-bold tabular-nums ${todayStats.lowStockCount > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-700 dark:text-slate-300'}`}>
                    {todayStats.lowStockCount}
                  </span>
                </button>
              </div>

              {/* Mobile / Tablet Clock & Quick Sync on Row 1 right */}
              <div className="flex lg:hidden items-center gap-2 shrink-0 text-[10px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                {isGoogleAuth && user && (
                  <button
                    type="button"
                    onClick={handleManualCloudSync}
                    disabled={cloudSyncState === 'syncing'}
                    className="p-1 text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-white transition-colors cursor-pointer"
                    title="Push local data to Cloud Firestore"
                  >
                    <RefreshCw size={11} className={cloudSyncState === 'syncing' ? 'animate-spin' : ''} />
                  </button>
                )}
                <StatusBarClock />
              </div>
            </div>

            <span className="hidden lg:block h-4 w-px bg-slate-200 dark:bg-slate-800 shrink-0" />

            {/* Group 2: Compact Duration Filter + Revenue + Net Profit */}
            <div className="flex items-center justify-between lg:justify-start gap-2 sm:gap-3 pt-1.5 lg:pt-0 border-t lg:border-t-0 border-slate-200 dark:border-slate-800 min-w-0 flex-wrap sm:flex-nowrap">
              {/* Sleek Inline Duration Control */}
              <div className="flex items-center gap-1 bg-slate-100 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 rounded-lg px-1.5 py-0.5 shrink-0">
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  className="p-0.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                  title="Previous Month"
                >
                  <ChevronLeft size={11} />
                </button>
                <span className="text-[10px] font-mono font-bold text-blue-700 dark:text-blue-400 uppercase tracking-wide min-w-[24px] text-center">
                  {monthsList[statsMonth]}
                </span>
                <button
                  type="button"
                  onClick={handleNextMonth}
                  className="p-0.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                  title="Next Month"
                >
                  <ChevronRight size={11} />
                </button>

                <span className="h-3 w-px bg-slate-300 dark:bg-slate-700" />

                <button
                  type="button"
                  onClick={handlePrevYear}
                  className="p-0.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer hidden sm:inline-flex"
                  title="Previous Year"
                >
                  <ChevronLeft size={10} />
                </button>
                <span className="text-[10px] font-mono font-semibold text-slate-700 dark:text-slate-300 px-0.5 tabular-nums">
                  {statsYear}
                </span>
                <button
                  type="button"
                  onClick={handleNextYear}
                  className="p-0.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer hidden sm:inline-flex"
                  title="Next Year"
                >
                  <ChevronRight size={10} />
                </button>

                <button
                  type="button"
                  onClick={() => setStatsFilterMode(prev => prev === 'all' ? 'monthly' : 'all')}
                  className={`ml-0.5 px-1.5 py-0.5 rounded text-[9px] font-mono uppercase font-bold transition-colors cursor-pointer ${
                    statsFilterMode === 'all'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700'
                  }`}
                  title="Toggle All-time vs Monthly stats"
                >
                  {statsFilterMode === 'all' ? 'All' : 'Mon'}
                </button>
              </div>

              {/* Revenue & Profit Telemetry */}
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div
                  className="flex items-center gap-1 text-[11px] font-mono shrink-0"
                  title={`Total Revenue for ${statsFilterMode === 'all' ? 'All Time' : `${monthsList[statsMonth]} ${statsYear}`}`}
                >
                  <TrendingUp size={11} className="text-blue-600 dark:text-blue-400 shrink-0" />
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase">Rev</span>
                  <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                    ₹{durationStats.revenue.toLocaleString('en-IN')}
                  </span>
                </div>

                {isAdmin && (
                  <>
                    <span className="h-3.5 w-px bg-slate-200 dark:bg-slate-800 shrink-0" />
                    <div
                      className="flex items-center gap-1 text-[11px] font-mono shrink-0"
                      title={`Net Profit for ${statsFilterMode === 'all' ? 'All Time' : `${monthsList[statsMonth]} ${statsYear}`} (Margin: ${durationStats.margin.toFixed(0)}%)`}
                    >
                      <IndianRupee size={11} className="text-emerald-600 dark:text-teal-400 shrink-0" />
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase">Profit</span>
                      <span className="font-bold text-emerald-700 dark:text-teal-300 tabular-nums">
                        ₹{durationStats.netProfit.toLocaleString('en-IN')}
                      </span>
                      <span className="text-[9px] text-slate-500 dark:text-slate-400 hidden sm:inline tabular-nums">
                        ({durationStats.margin.toFixed(0)}%)
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Desktop Right: Cloud Push + Live Clock */}
            <div className="hidden lg:flex items-center gap-2.5 shrink-0 ml-auto">
              {isGoogleAuth && user && (
                <button
                  type="button"
                  onClick={handleManualCloudSync}
                  disabled={cloudSyncState === 'syncing'}
                  className="flex items-center gap-1 px-2 py-0.5 bg-blue-50 hover:bg-blue-100 border border-blue-200 dark:bg-blue-500/10 dark:hover:bg-blue-500/20 dark:border-blue-500/30 rounded-md text-[10px] text-blue-700 dark:text-blue-200 font-mono font-bold transition-colors active:scale-95 cursor-pointer"
                  title="Push local database to Cloud Firestore"
                >
                  <RefreshCw size={10} className={`text-blue-600 dark:text-blue-400 ${cloudSyncState === 'syncing' ? 'animate-spin' : ''}`} />
                  <span>{cloudSyncState === 'syncing' ? 'SYNCING' : cloudSyncState === 'synced' ? 'SYNCED' : 'SYNC'}</span>
                </button>
              )}
              <span className="h-3.5 w-px bg-slate-200 dark:bg-slate-800" />
              <div className="text-[11px] font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                <StatusBarClock />
              </div>
            </div>
          </div>

          {/* Inline Firebase Auth / Cloud Sync Error Banner */}
          {(authError || syncError) && (
            <div className="mt-1.5 pt-1.5 border-t border-rose-200 dark:border-rose-500/30 flex items-center justify-between gap-2 text-[10px] font-mono text-rose-700 dark:text-rose-300">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle size={12} className="text-rose-600 dark:text-rose-400 shrink-0" />
                <span className="break-words">{authError || syncError}</span>
              </div>
              {syncError && isGoogleAuth && (
                <button
                  type="button"
                  onClick={handleManualCloudSync}
                  disabled={cloudSyncState === 'syncing'}
                  className="shrink-0 px-2 py-0.5 rounded bg-rose-100 hover:bg-rose-200 border border-rose-300 text-rose-800 dark:bg-rose-500/20 dark:hover:bg-rose-500/30 dark:border-rose-500/40 dark:text-rose-200 font-bold uppercase tracking-wider cursor-pointer"
                >
                  Retry Sync
                </button>
              )}
            </div>
          )}
        </div>

        {/* Dynamic Display Canvas (Subtle Slate Canvas in Light Mode so White Rounded-2xl Cards Pop!) */}
        <main className="flex-1 bg-slate-100/70 dark:bg-[#0D121F] border border-slate-200 dark:border-slate-800 rounded-[20px] sm:rounded-[24px] shadow-sm dark:shadow-2xl flex flex-col overflow-hidden min-h-[500px]">

          {/* Core View Canvas Container */}
          <div className="flex-1 overflow-y-auto px-2.5 sm:px-5 py-3 sm:py-4 space-y-4 pb-24 xl:pb-4">
            {activeTab === 'dashboard' && (
              <DashboardView
                isAdmin={isAdmin}
                products={products}
                transactions={transactions}
                categories={categories}
                addTransaction={addTransaction}
                updateProduct={updateProduct}
                setActiveTab={setActiveTab}
                setSelectedProductForEdit={setSelectedProductForEdit}
                restoreDatabase={restoreDatabase}
                markAsSynced={markAsSynced}
                // Local SQLite DB Props
                snapshots={snapshots}
                dbStats={dbStats}
                createManualSnapshot={createManualSnapshot}
                restoreFromSnapshot={restoreFromSnapshot}
                removeSnapshot={removeSnapshot}
                exportLocalBackup={exportLocalBackup}
                exportEncryptedBackup={exportEncryptedBackup}
                restoreEncryptedBackup={restoreEncryptedBackup}
                checkDbIntegrity={checkDbIntegrity}
                // Firebase Props
                user={user}
                fbLoading={fbLoading}
                fbCategories={fbCategories}
                fbProducts={fbProducts}
                fbTransactions={fbTransactions}
                fbLogin={handleLoginClick}
                fbLogout={fbLogout}
                pushLocalToCloud={pushLocalToCloud}
                // Duration & Financial Filter Props
                selectedMonth={statsMonth}
                setSelectedMonth={setStatsMonth}
                selectedYear={statsYear}
                setSelectedYear={setStatsYear}
                filterMode={statsFilterMode}
                setFilterMode={setStatsFilterMode}
                // Phase 1 Khata POS Integration
                activeUserName={effectiveUserName}
                recordCreditSaleToKhata={recordCreditSaleToKhata}
                shopUpiId={shopUpiId}
                shopProfile={shopProfile}
                onExportFullBackup={handleExportBackup}
                onImportFullBackup={handleImportBackup}
                // Phase 2 Ready Repair Jobs on Home
                repairJobs={repairJobs}
                updateRepairJob={updateRepairJob}
                addFrpRecord={addFrpRecord}
                updateFrpRecord={updateFrpRecord}
                khataParties={khataParties}
                khataEntries={khataEntries}
              />
            )}

            <Suspense
              fallback={
                <div className="flex items-center justify-center py-20 text-xs font-mono text-gray-400 gap-2">
                  <div className="w-4 h-4 border-2 border-[#5B8DEF] border-t-transparent rounded-full animate-spin" />
                  <span>Loading module...</span>
                </div>
              }
            >
              {activeTab === 'khata' && (
                <AccountsHubView
                  isAdmin={isAdmin}
                  activeUserName={effectiveUserName}
                  transactions={transactions}
                  khataParties={khataParties}
                  khataEntries={khataEntries}
                  shopExpenses={shopExpenses}
                  gallaClosings={gallaClosings}
                  repairJobs={repairJobs}
                  shopUpiId={shopUpiId}
                  shopProfile={shopProfile}
                  onUpdateShopUpiId={updateShopUpiId}
                  onAddParty={addKhataParty}
                  onUpdateParty={updateKhataParty}
                  onDeleteParty={deleteKhataParty}
                  onAddEntry={addKhataEntry}
                  onDeleteEntry={deleteKhataEntry}
                  onAddExpense={addShopExpense}
                  onDeleteExpense={deleteShopExpense}
                  onSaveClosing={saveGallaClosing}
                  onDeleteClosing={deleteGallaClosing}
                />
              )}

              {activeTab === 'frp' && (
                <ServiceHubView
                  isAdmin={isAdmin}
                  activeUserName={effectiveUserName}
                  shopUpiId={shopUpiId}
                  shopProfile={shopProfile}
                  repairJobs={repairJobs}
                  onAddRepairJob={addRepairJob}
                  onUpdateRepairJob={updateRepairJob}
                  onDeleteRepairJob={deleteRepairJob}
                  onAddTransaction={addTransaction}
                  onRecordCreditSaleToKhata={recordCreditSaleToKhata}
                  frpRecords={frpRecords}
                  addFrpRecord={addFrpRecord}
                  updateFrpRecord={updateFrpRecord}
                  deleteFrpRecord={deleteFrpRecord}
                />
              )}

              {activeTab === 'inventory' && (
                <InventoryView
                  isAdmin={isAdmin}
                  products={products}
                  categories={categories}
                  addProduct={addProduct}
                  updateProduct={updateProduct}
                  deleteProduct={deleteProduct}
                  addNewCategory={addNewCategory}
                  updateCategory={updateCategory}
                  deleteCategory={deleteCategory}
                  addTransaction={addTransaction}
                  selectedProductForEdit={selectedProductForEdit}
                  clearSelectedProductForEdit={clearSelectedProductForEdit}
                />
              )}

              {activeTab === 'history' && (
                <HistoryView
                  isAdmin={isAdmin}
                  transactions={transactions}
                  categories={categories}
                  products={products}
                  shopUpiId={shopUpiId}
                  shopProfile={shopProfile}
                  deleteTransaction={deleteTransaction}
                  clearAllTransactions={async () => {
                    if (!isAdmin) return;
                    const confirmed = await confirmAction({
                      title: 'Clear All Transaction History?',
                      message: 'This will permanently wipe all transaction history from local & cloud storage. Proceed?',
                      confirmLabel: 'Wipe All History',
                      destructive: true
                    });
                    if (confirmed) {
                      clearAllTransactions();
                      notify('All transaction history cleared.', 'info');
                    }
                  }}
                  addTransaction={addTransaction}
                />
              )}

              {activeTab === 'marketing' && (
                <MarketingView
                  transactions={transactions}
                />
              )}
            </Suspense>
          </div>
        </main>
      </div>

      {/* ========================================================= */}
      {/* MOBILE & TABLET BOTTOM NAVIGATION BAR (Visible below xl) */}
      {/* ========================================================= */}
      <nav className="xl:hidden fixed bottom-2.5 inset-x-2 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[540px] bg-white/95 dark:bg-[#111827]/95 backdrop-blur-lg border border-slate-200 dark:border-slate-800 py-1.5 px-1.5 flex justify-around items-center select-none z-40 rounded-2xl shadow-lg shadow-slate-900/10 dark:shadow-[0_12px_32px_rgba(0,0,0,0.7)]">
        {/* TAB 1: DASHBOARD */}
        <button
          onClick={() => setActiveTab('dashboard')}
          className={`flex flex-col items-center gap-0.5 py-1 px-1.5 rounded-xl transition-all active:scale-[0.95] relative min-w-0 ${
            activeTab === 'dashboard' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <div className={`p-1.5 rounded-lg transition-colors ${activeTab === 'dashboard' ? 'bg-blue-50 dark:bg-blue-500/15' : ''}`}>
            <LayoutDashboard size={17} />
          </div>
          <span className="text-[8px] font-mono font-bold uppercase tracking-wide">Home</span>
        </button>

        {/* TAB 2: INVENTORY */}
        <button
          onClick={() => setActiveTab('inventory')}
          className={`flex flex-col items-center gap-0.5 py-1 px-1.5 rounded-xl transition-all active:scale-[0.95] relative min-w-0 ${
            activeTab === 'inventory' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <div className={`p-1.5 rounded-lg transition-colors ${activeTab === 'inventory' ? 'bg-blue-50 dark:bg-blue-500/15' : ''}`}>
            <Package size={17} />
          </div>
          <span className="text-[8px] font-mono font-bold uppercase tracking-wide">Stock</span>
        </button>

        {/* TAB 3: KHATA & GALLA */}
        <button
          onClick={() => setActiveTab('khata')}
          className={`flex flex-col items-center gap-0.5 py-1 px-1.5 rounded-xl transition-all active:scale-[0.95] relative min-w-0 ${
            activeTab === 'khata' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <div className={`p-1.5 rounded-lg transition-colors ${activeTab === 'khata' ? 'bg-blue-50 dark:bg-blue-500/15' : ''}`}>
            <BookOpen size={17} />
          </div>
          <span className="text-[8px] font-mono font-bold uppercase tracking-wide">Khata</span>
        </button>

        {/* TAB 4: REPAIRS & SOFTWARE */}
        <button
          onClick={() => setActiveTab('frp')}
          className={`flex flex-col items-center gap-0.5 py-1 px-1.5 rounded-xl transition-all active:scale-[0.95] relative min-w-0 ${
            activeTab === 'frp' ? 'text-teal-600 dark:text-teal-400' : 'text-slate-500 dark:text-slate-400 hover:text-teal-700 dark:hover:text-teal-300'
          }`}
        >
          <div className={`p-1.5 rounded-lg transition-colors ${activeTab === 'frp' ? 'bg-teal-50 dark:bg-teal-500/15' : ''}`}>
            <Wrench size={17} />
          </div>
          <span className="text-[8px] font-mono font-bold uppercase tracking-wide">Repairs</span>
        </button>

        {/* TAB 5: LEDGER HISTORY */}
        <button
          onClick={() => setActiveTab('history')}
          className={`flex flex-col items-center gap-0.5 py-1 px-1.5 rounded-xl transition-all active:scale-[0.95] relative min-w-0 ${
            activeTab === 'history' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <div className={`p-1.5 rounded-lg transition-colors ${activeTab === 'history' ? 'bg-blue-50 dark:bg-blue-500/15' : ''}`}>
            <History size={17} />
          </div>
          <span className="text-[8px] font-mono font-bold uppercase tracking-wide">Ledger</span>
        </button>

        {/* TAB 6: MARKETING */}
        <button
          onClick={() => setActiveTab('marketing')}
          className={`flex flex-col items-center gap-0.5 py-1 px-1.5 rounded-xl transition-all active:scale-[0.95] relative min-w-0 ${
            activeTab === 'marketing' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          <div className={`p-1.5 rounded-lg transition-colors ${activeTab === 'marketing' ? 'bg-blue-50 dark:bg-blue-500/15' : ''}`}>
            <Megaphone size={17} />
          </div>
          <span className="text-[8px] font-mono font-bold uppercase tracking-wide">Market</span>
        </button>
      </nav>

      {/* ========================================================= */}
      {/* SECURITY LOCK & OWNER MODE MODALS (STRICTLY OWNER-ONLY) */}
      {/* ========================================================= */}
      {isOwner && (
        <PinLockModal
          isOpen={isLocked || showPinLockModal}
          isInitialLock={isLocked}
          onSuccess={(unlockedUser) => {
            setActiveUser(unlockedUser);
            setIsLocked(false);
            setShowPinLockModal(false);
          }}
          onClose={() => {
            if (!isLocked) setShowPinLockModal(false);
          }}
        />
      )}

      <Suspense fallback={null}>
        {isOwner && showUserModal && (
          <UserManagementModal
            isOpen={showUserModal}
            isOwner={isOwner}
            ownerEmail={authorizedEmail}
            allowedStaff={allowedStaff}
            onAddAllowedStaff={addAllowedStaff}
            onRemoveAllowedStaff={removeAllowedStaff}
            onClose={() => setShowUserModal(false)}
            onUserSwitched={(newUser) => {
              setActiveUser(newUser);
            }}
            onRequestPinUnlock={() => setShowPinLockModal(true)}
          />
        )}

        {isOwner && showShopProfileModal && (
          <ShopProfileModal
            isOpen={showShopProfileModal}
            profile={shopProfile}
            onSave={(updated) => {
              updateShopProfile(updated);
              notify('Shop profile updated across all bills, thermal slips & WhatsApp receipts!', 'success');
            }}
            onClose={() => setShowShopProfileModal(false)}
          />
        )}
      </Suspense>
    </div>
  );
}
