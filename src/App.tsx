import React, { useState, useEffect, useCallback, useRef, Suspense, lazy } from 'react';
import { useStorage } from './hooks/useStorage';
import { useFirebase, SHARED_SHOP_ID } from './hooks/useFirebase';
import {
  DEFAULT_CATEGORIES,
  Category,
  Transaction,
  FrpRecord,
  KhataParty,
  KhataEntry,
  ShopExpense,
  GallaClosing,
  RepairJob
} from './types';
import { DashboardView } from './components/DashboardView';
import { PinLockModal } from './components/PinLockModal';
import { useAppDialog } from './components/AppDialogProvider';
import { pullFrpFromGoogleSheet } from './services/frpDriveSync';
import { PWAInstallButton } from './components/PWAInstallButton';
import { LoginScreen, CommercialThemeMode } from './components/LoginScreen';
import { isTransientOfflineError, activeFirebaseProjectId } from './lib/firebase';
import { maskImei } from './utils/security';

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
  Store,
  Plus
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
    fbShopBranding,
    dbLoaded,
    isOnline,
    fbFromCache,
    fbHasPendingWrites,
    fbOfflineDegraded,
    fbDeletedRecords,
    fbRemovedEvents,
    login: fbLogin,
    logout: fbLogout,
    pushLocalToCloud,
    getCloudDocIds,
    isConfigured
  } = useFirebase();

  const { notify, notifyWithUndo, confirmAction } = useAppDialog();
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
    brandingSettings,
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
    addTransaction,
    deleteTransaction,
    clearAllTransactions,
    addFrpRecord,
    updateFrpRecord,
    deleteFrpRecord,
    pendingFrpDriveCount,
    pendingFrpPreviews,
    retryFrpDriveSync,
    uploadFrpSlipToDrive,
    addKhataParty,
    updateKhataParty,
    deleteKhataParty,
    addKhataEntry,
    updateKhataEntry,
    deleteKhataEntry,
    recordCreditSaleToKhata,
    addShopExpense,
    deleteShopExpense,
    saveGallaClosing,
    deleteGallaClosing,
    updateShopUpiId,
    updateShopProfile,
    updateBrandingSettings,
    updateQuickRepairItems,
    addRepairJob,
    updateRepairJob,
    deleteRepairJob,
    restoreDatabase,
    mergeCloudData,
    isDbInitialized,
    markAsSynced,
    pendingDeletes,
    pendingWritesCount,
    flushPendingDeletes,
    clearPendingWrites,
    isRecordDeleted,
    snapshots,
    dbStats,
    createManualSnapshot,
    restoreFromSnapshot,
    removeSnapshot,
    exportLocalBackup,
    exportEncryptedBackup,
    restoreEncryptedBackup,
    checkDbIntegrity,
    recycleBin,
    restoreFromRecycleBin,
    permanentlyDeleteFromRecycleBin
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
    authRole,
    fbShopBranding,
    fbFromCache,
    fbHasPendingWrites,
    isOnline,
    getCloudDocIds,
    notifyWithUndo,
    fbDeletedRecords,
    fbRemovedEvents
  );

  const [serviceHubSubTab, setServiceHubSubTab] = useState<'jobs' | 'frp'>('jobs');
  const [frpAutoOpenNonce, setFrpAutoOpenNonce] = useState<number>(0);
  const handleOpenFrpRegister = (openNewEntryForm: boolean = false) => {
    setServiceHubSubTab('frp');
    setActiveTab('frp');
    if (openNewEntryForm) {
      setFrpAutoOpenNonce((n) => n + 1);
    }
  };

  // --- SAFE NON-DESTRUCTIVE LIVE SHARED-WORKSPACE MERGE (Owner & Staff stay synced in real time) ---
  useEffect(() => {
    if (!user || user.isAnonymous || !authRole) return;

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
    const todayKhataCollected = khataEntries.reduce((sum, e) => {
      if (e.entryType !== 'payment') return sum;
      if ((e.description || '').startsWith('Jama at Billing')) return sum;
      const d = new Date(e.date);
      if (isNaN(d.getTime())) return sum;
      if (d.getFullYear() === todayYear && d.getMonth() === todayMonth && d.getDate() === todayDate) {
        return sum + (Number(e.amount) || 0);
      }
      return sum;
    }, 0);
    const lowStockCount = products.filter(p => (p.quantity !== undefined ? p.quantity : (p as any).stock || 0) < 5).length;
    return { totalSales, billCount, todayKhataCollected, lowStockCount };
  }, [transactions, products, khataEntries]);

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

  // --- COMMERCIAL TWO-MODE THEME STATE (Charcoal Gold & Midnight Sky) ---
  const [themeMode, setThemeMode] = useState<CommercialThemeMode>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('shivaji_commercial_theme');
      if (saved === 'charcoal' || saved === 'midnight') return saved;
    }
    return 'charcoal';
  });

  const handleSetTheme = (mode: CommercialThemeMode) => {
    setThemeMode(mode);
    if (typeof window !== 'undefined') {
      localStorage.setItem('shivaji_commercial_theme', mode);
    }
  };

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.add('dark');
    document.documentElement.classList.toggle('theme-midnight', themeMode === 'midnight');
    document.documentElement.classList.toggle('theme-charcoal', themeMode !== 'midnight');
    document.documentElement.style.colorScheme = 'dark';
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', themeMode === 'midnight' ? '#0B132B' : '#18181B');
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
    if (fbFromCache || fbHasPendingWrites || fbOfflineDegraded) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    if (autoSyncInFlightRef.current) return;

    const toMs = (v?: string) => {
      if (!v) return 0;
      const ms = Date.parse(v);
      return Number.isFinite(ms) ? ms : 0;
    };

    const fbCatMap = new Map<string, (typeof fbCategories)[number]>();
    fbCategories.forEach((c) => fbCatMap.set(c.key, c));
    const missingOrModifiedCategories = isOwner
      ? categories.filter((c) => !fbCatMap.has(c.key))
      : [];

    const fbProdMap = new Map<string, (typeof fbProducts)[number]>();
    fbProducts.forEach((p) => fbProdMap.set(p.id, p));
    const missingOrModifiedProducts = products.filter((p) => {
      if (isRecordDeleted('products', p.id)) return false;
      const fp = fbProdMap.get(p.id);
      if (!fp) return true;
      return toMs(p.lastUpdated) > toMs(fp.lastUpdated);
    });

    const fbTxIds = new Set(fbTransactions.map((t) => t.id));
    const missingTransactions = transactions.filter(
      (t) => !isRecordDeleted('transactions', t.id) && !fbTxIds.has(t.id)
    );

    const fbFrpIds = new Set((fbFrpRecords || []).map((r) => r.id));
    const missingFrpRecords = frpRecords.filter(
      (r) => !isRecordDeleted('frp_records', r.id) && !fbFrpIds.has(r.id)
    );

    const fbPartyMap = new Map<string, (typeof khataParties)[number]>();
    (fbKhataParties || []).forEach((p) => fbPartyMap.set(p.id, p));
    const missingOrModifiedKhataParties = khataParties.filter((p) => {
      if (isRecordDeleted('khata_parties', p.id)) return false;
      const fp = fbPartyMap.get(p.id);
      return !fp || toMs(p.updatedAt) > toMs(fp.updatedAt);
    });

    const fbEntryIds = new Set((fbKhataEntries || []).map((e) => e.id));
    const missingKhataEntries = khataEntries.filter(
      (e) =>
        !isRecordDeleted('khata_entries', e.id) &&
        !isRecordDeleted('khata_parties', e.partyId) &&
        !fbEntryIds.has(e.id)
    );

    const fbExpIds = new Set((fbShopExpenses || []).map((e) => e.id));
    const missingShopExpenses = shopExpenses.filter(
      (e) => !isRecordDeleted('shop_expenses', e.id) && !fbExpIds.has(e.id)
    );

    const fbGallaMap = new Map<string, (typeof gallaClosings)[number]>();
    (fbGallaClosings || []).forEach((g) => fbGallaMap.set(g.id, g));
    const missingOrModifiedGallaClosings = gallaClosings.filter((g) => {
      const fg = fbGallaMap.get(g.id);
      return !fg || toMs(g.closedAt) > toMs(fg.closedAt);
    });

    const fbJobMap = new Map<string, (typeof repairJobs)[number]>();
    (fbRepairJobs || []).forEach((j) => fbJobMap.set(j.id, j));
    const missingOrModifiedRepairJobs = repairJobs.filter((j) => {
      if (isRecordDeleted('repair_jobs', j.id)) return false;
      const fj = fbJobMap.get(j.id);
      return !fj || toMs(j.updatedAt || j.createdAt) > toMs(fj.updatedAt || fj.createdAt);
    });

    const needsProfileSync =
      isOwner &&
      !!shopProfile?.shopName?.trim() &&
      !fbShopProfile;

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

    if (totalPending === 0 && pendingDeletes.length === 0) return;

    const diffSig = [
      user.uid,
      reconnectTrigger,
      pendingDeletes.map((d) => `${d.collection}:${d.docId}`).join(','),
      missingOrModifiedCategories
        .map((c) => `${c.key}:${c.name}:${(c.subTags || []).join('~')}:${c.sortOrder ?? 99}`)
        .join(','),
      missingOrModifiedProducts.map((p) => `${p.id}:${p.lastUpdated}:${p.subTag || ''}`).join(','),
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
        if (pendingDeletes.length > 0) {
          await flushPendingDeletes();
        }
        if (totalPending === 0) {
          clearPendingWrites();
          markAsSynced();
          setCloudSyncState('synced');
          setTimeout(() => setCloudSyncState('idle'), 2000);
          return;
        }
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
          needsProfileSync ? shopProfile : undefined,
          undefined,
          isRecordDeleted
        );
        if (result && result.failedCollections.length > 0) {
          setCloudSyncState('error');
        } else if (result?.offlineDeferred) {
          lastAutoSyncSigRef.current = '';
          setCloudSyncState('idle');
        } else {
          clearPendingWrites();
          markAsSynced();
          setCloudSyncState('synced');
          setTimeout(() => setCloudSyncState('idle'), 2000);
        }
      } catch (err) {
        lastAutoSyncSigRef.current = '';
        if (isTransientOfflineError(err) || (typeof navigator !== 'undefined' && !navigator.onLine)) {
          setCloudSyncState('idle');
        } else {
          setCloudSyncState('error');
        }
      } finally {
        autoSyncInFlightRef.current = false;
      }
    })();
  }, [
    user,
    authRole,
    isOwner,
    isDbInitialized,
    dbLoaded,
    fbLoading,
    isOnline,
    fbFromCache,
    fbHasPendingWrites,
    fbOfflineDegraded,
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
    pendingDeletes,
    flushPendingDeletes,
    clearPendingWrites,
    isRecordDeleted,
    pushLocalToCloud,
    markAsSynced
  ]);

  // --- ONE-TIME AUTO-PUSH LOCAL SQLITE DATA ON FIRST LOGIN (ensures older AI Studio / local entries reach Vercel & other devices) ---
  const firstLoginPushAttemptedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!user || user.isAnonymous || !authRole || !isDbInitialized || !dbLoaded || fbLoading || !isOnline) return;
    if (fbFromCache || fbHasPendingWrites || fbOfflineDegraded) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    const flagKey = `shivaji_first_login_autopush_v1_${SHARED_SHOP_ID}_${user.uid}`;
    if (firstLoginPushAttemptedRef.current.has(flagKey)) return;
    try {
      if (window.localStorage.getItem(flagKey) === 'done') return;
    } catch {}

    const localHasData =
      products.length > 0 ||
      transactions.length > 0 ||
      frpRecords.length > 0 ||
      khataParties.length > 0 ||
      khataEntries.length > 0 ||
      shopExpenses.length > 0 ||
      gallaClosings.length > 0 ||
      repairJobs.length > 0;
    if (!localHasData) return;

    firstLoginPushAttemptedRef.current.add(flagKey);

    const toMs = (v?: string) => {
      if (!v) return 0;
      const ms = Date.parse(v);
      return Number.isFinite(ms) ? ms : 0;
    };

    const fbCatKeys = new Set(fbCategories.map((c) => c.key));
    const fbProdMap = new Map<string, (typeof fbProducts)[number]>(fbProducts.map((p) => [p.id, p]));
    const fbTxIds = new Set(fbTransactions.map((t) => t.id));
    const fbFrpIds = new Set((fbFrpRecords || []).map((r) => r.id));
    const fbPartyMap = new Map<string, (typeof fbKhataParties)[number]>((fbKhataParties || []).map((p) => [p.id, p]));
    const fbEntryIds = new Set((fbKhataEntries || []).map((e) => e.id));
    const fbExpIds = new Set((fbShopExpenses || []).map((e) => e.id));
    const fbGallaMap = new Map<string, (typeof fbGallaClosings)[number]>((fbGallaClosings || []).map((g) => [g.id, g]));
    const fbJobMap = new Map<string, (typeof fbRepairJobs)[number]>((fbRepairJobs || []).map((j) => [j.id, j]));

    const catsToPush = isOwner ? categories.filter((c) => !fbCatKeys.has(c.key)) : [];
    const prodsToPush = products.filter((p) => {
      if (isRecordDeleted('products', p.id)) return false;
      const fp = fbProdMap.get(p.id);
      return !fp || toMs(p.lastUpdated) > toMs(fp.lastUpdated);
    });
    const txsToPush = transactions.filter((t) => !isRecordDeleted('transactions', t.id) && !fbTxIds.has(t.id));
    const frpsToPush = frpRecords.filter((r) => !isRecordDeleted('frp_records', r.id) && !fbFrpIds.has(r.id));
    const partiesToPush = khataParties.filter((p) => {
      if (isRecordDeleted('khata_parties', p.id)) return false;
      const fp = fbPartyMap.get(p.id);
      return !fp || toMs(p.updatedAt) > toMs(fp.updatedAt);
    });
    const entriesToPush = khataEntries.filter(
      (e) => !isRecordDeleted('khata_entries', e.id) && !isRecordDeleted('khata_parties', e.partyId) && !fbEntryIds.has(e.id)
    );
    const expsToPush = shopExpenses.filter((e) => !isRecordDeleted('shop_expenses', e.id) && !fbExpIds.has(e.id));
    const gallaToPush = gallaClosings.filter((g) => {
      const fg = fbGallaMap.get(g.id);
      return !fg || toMs(g.closedAt) > toMs(fg.closedAt);
    });
    const jobsToPush = repairJobs.filter((j) => {
      if (isRecordDeleted('repair_jobs', j.id)) return false;
      const fj = fbJobMap.get(j.id);
      return !fj || toMs(j.updatedAt || j.createdAt) > toMs(fj.updatedAt || fj.createdAt);
    });
    const totalToPush =
      catsToPush.length +
      prodsToPush.length +
      txsToPush.length +
      frpsToPush.length +
      partiesToPush.length +
      entriesToPush.length +
      expsToPush.length +
      gallaToPush.length +
      jobsToPush.length;

    if (totalToPush === 0) {
      try {
        window.localStorage.setItem(flagKey, 'done');
      } catch {}
      return;
    }

    (async () => {
      try {
        setCloudSyncState('syncing');
        const result = await pushLocalToCloud(
          catsToPush,
          prodsToPush,
          txsToPush,
          frpsToPush,
          partiesToPush,
          entriesToPush,
          expsToPush,
          gallaToPush,
          jobsToPush,
          isOwner && !fbShopProfile ? shopProfile : undefined,
          undefined,
          isRecordDeleted
        );
        if (result.failedCollections.length === 0 && !result.offlineDeferred) {
          try {
            window.localStorage.setItem(flagKey, 'done');
          } catch {}
          setCloudSyncState('synced');
          setTimeout(() => setCloudSyncState('idle'), 2000);
        } else if (result.failedCollections.length > 0) {
          firstLoginPushAttemptedRef.current.delete(flagKey);
          setCloudSyncState('error');
        } else {
          firstLoginPushAttemptedRef.current.delete(flagKey);
          setCloudSyncState('idle');
        }
      } catch (err) {
        firstLoginPushAttemptedRef.current.delete(flagKey);
        if (!isTransientOfflineError(err)) {
          console.warn('[Shivaji Cloud Sync] First-login background auto-push failed:', err);
          setCloudSyncState('error');
        }
      }
    })();
  }, [
    user,
    authRole,
    isOwner,
    isDbInitialized,
    dbLoaded,
    fbLoading,
    isOnline,
    fbFromCache,
    fbHasPendingWrites,
    fbOfflineDegraded,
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
    isRecordDeleted,
    pushLocalToCloud
  ]);

  const handleLoginClick = async (selectedRole: ZeroTrustRole = 'owner') => {
    if (!isConfigured) {
      return;
    }
    await fbLogin(selectedRole);
  };

  const totalPendingSyncCount = React.useMemo(() => {
    const queuedCount = pendingDeletes.length + pendingWritesCount;
    if (queuedCount > 0) return queuedCount;
    return fbHasPendingWrites ? 1 : 0;
  }, [pendingDeletes.length, pendingWritesCount, fbHasPendingWrites]);

  const handleManualCloudSync = async () => {
    if (!isGoogleAuth || !user) {
      await handleLoginClick('owner');
      return;
    }
    if (!isOnline) {
      setCloudSyncState('idle');
      return;
    }
    try {
      setCloudSyncState('syncing');
      if (pendingDeletes.length > 0) {
        await flushPendingDeletes();
      }
      const result = await pushLocalToCloud(
        categories,
        products.filter((p) => !isRecordDeleted('products', p.id)),
        transactions.filter((t) => !isRecordDeleted('transactions', t.id)),
        frpRecords.filter((r) => !isRecordDeleted('frp_records', r.id)),
        khataParties.filter((p) => !isRecordDeleted('khata_parties', p.id)),
        khataEntries.filter(
          (e) => !isRecordDeleted('khata_entries', e.id) && !isRecordDeleted('khata_parties', e.partyId)
        ),
        shopExpenses.filter((e) => !isRecordDeleted('shop_expenses', e.id)),
        gallaClosings,
        repairJobs.filter((j) => !isRecordDeleted('repair_jobs', j.id)),
        isOwner ? shopProfile : undefined,
        isOwner ? brandingSettings : undefined,
        isRecordDeleted
      );
      if (result && result.failedCollections.length > 0) {
        setCloudSyncState('error');
        notify(result.errorMessage || `Firebase sync blocked on: ${result.failedCollections.join(', ')}`, 'error');
      } else if (result?.offlineDeferred) {
        // Silent graceful handling when mobile data temporarily cannot reach Firestore
        setCloudSyncState('idle');
      } else {
        clearPendingWrites();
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
      if (isTransientOfflineError(err) || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        setCloudSyncState('idle');
      } else {
        setCloudSyncState('error');
        notify(err?.message || 'Firebase cloud sync failed.', 'error');
      }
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
    e.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const fileContent = String(event.target?.result || '').trim();
        const backup = JSON.parse(fileContent);

        const looksLikeFrpItem = (obj: any): boolean => {
          if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
          return Boolean(
            obj.mobileBrand ||
              obj.modelName ||
              obj.imei1 ||
              obj.workType ||
              obj.tokenNo ||
              obj.customerName ||
              obj.customerMobile ||
              obj.shopName ||
              obj.billStatus ||
              obj.technicianNotes ||
              obj.technicalNotes
          );
        };

        const normalizeImportedFrpRecord = (raw: any, index: number): FrpRecord | null => {
          if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
          const nowIso = new Date().toISOString();
          const rawId = String(raw.id || raw.recordId || raw._id || '').trim();
          const safeId = rawId
            ? rawId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100)
            : `frp_imp_${Date.now().toString(36)}_${index}`;
          const customerType: FrpRecord['customerType'] =
            raw.customerType === 'other_shop' || raw.customerType === 'shopkeeper' || raw.customerType === 'dealer'
              ? 'other_shop'
              : 'direct_customer';
          const rawPayment = String(raw.paymentMode || raw.paymentStatus || 'Cash').trim();
          const paymentMode: FrpRecord['paymentMode'] =
            rawPayment === 'UPI' || rawPayment === 'Card' || rawPayment === 'Pending'
              ? rawPayment
              : rawPayment.toLowerCase().includes('credit') || rawPayment.toLowerCase().includes('udhaar')
                ? 'Pending'
                : 'Cash';
          const rawStatus = String(raw.status || 'Completed').trim();
          const status: FrpRecord['status'] =
            rawStatus === 'In-Progress' || rawStatus === 'Suspicious / Rejected'
              ? rawStatus
              : 'Completed';
          const chargeVal = Number(raw.charge ?? raw.amount ?? raw.price ?? 0);
          const dateVal = String(raw.date || raw.createdAt || nowIso).trim();
          const tokenNo = String(raw.tokenNo || raw.token || `FRP-${safeId.slice(-4).toUpperCase()}`).trim().slice(0, 64);

          const cleanHttps = (v: unknown): string | undefined => {
            if (typeof v !== 'string') return undefined;
            const s = v.replace(/[\r\n\t]+/g, '').trim();
            return /^https:\/\/\S+$/i.test(s) ? s.slice(0, 600) : undefined;
          };

          const docUrls = Array.isArray(raw.docDriveUrls)
            ? raw.docDriveUrls.map((u: unknown) => cleanHttps(u)).filter((u: string | undefined): u is string => Boolean(u)).slice(0, 2)
            : undefined;

          return {
            id: safeId,
            tokenNo,
            date: dateVal.slice(0, 64),
            customerType,
            customerName: String(raw.customerName || raw.shopName || raw.shopkeeperName || 'Customer').trim().slice(0, 150),
            customerMobile: String(raw.customerMobile || raw.phone || raw.mobile || '').trim().slice(0, 40),
            customerAadhar: String(raw.customerAadhar || raw.aadhar || raw.aadhaar || '').trim().slice(0, 128),
            customerAddress: String(raw.customerAddress || raw.address || '').trim().slice(0, 400),
            idProofType: String(raw.idProofType || (customerType === 'other_shop' ? 'No ID (Shop Dealer)' : 'Aadhaar Card')).trim().slice(0, 64) as FrpRecord['idProofType'],
            idProofNumber: String(raw.idProofNumber || raw.idNumber || '').trim().slice(0, 128),
            customerPhotoUrl: cleanHttps(raw.customerPhotoUrl),
            fileUrl: cleanHttps(raw.fileUrl || raw.driveFileUrl),
            slipDriveUrl: cleanHttps(raw.slipDriveUrl),
            docDriveUrl: cleanHttps(raw.docDriveUrl),
            docDriveUrls: docUrls && docUrls.length > 0 ? docUrls : undefined,
            sheetUrl: cleanHttps(raw.sheetUrl),
            driveSyncStatus:
              raw.driveSyncStatus === 'synced' || raw.driveSyncStatus === 'pending' || raw.driveSyncStatus === 'failed'
                ? raw.driveSyncStatus
                : undefined,
            driveSyncError: typeof raw.driveSyncError === 'string' ? raw.driveSyncError.slice(0, 300) : undefined,
            driveFileName: typeof raw.driveFileName === 'string' ? raw.driveFileName.slice(0, 180) : undefined,
            shopName: String(raw.shopName || '').trim().slice(0, 150),
            shopkeeperName: String(raw.shopkeeperName || '').trim().slice(0, 150),
            shopkeeperMobile: String(raw.shopkeeperMobile || '').trim().slice(0, 40),
            mobileBrand: String(raw.mobileBrand || raw.brand || 'Mobile').trim().slice(0, 80),
            modelName: String(raw.modelName || raw.model || 'Device').trim().slice(0, 120),
            basebandVersion: String(raw.basebandVersion || '').trim().slice(0, 120),
            androidVersion: String(raw.androidVersion || '').trim().slice(0, 64),
            imei1: String(raw.imei1 || raw.imei || '').trim().slice(0, 128),
            imei2: String(raw.imei2 || '').trim().slice(0, 128),
            serialNumber: String(raw.serialNumber || raw.sn || '').trim().slice(0, 120),
            billStatus: String(raw.billStatus || 'other').trim().slice(0, 64) as FrpRecord['billStatus'],
            ...(typeof raw.documentProofType === 'string' && raw.documentProofType.trim()
              ? { documentProofType: raw.documentProofType.trim() as FrpRecord['documentProofType'] }
              : {}),
            workType: String(raw.workType || raw.serviceType || 'FRP Unlock').trim().slice(0, 120),
            charge: Number.isFinite(chargeVal) && chargeVal >= 0 ? chargeVal : 0,
            paymentMode,
            status,
            technicianNotes: String(raw.technicianNotes ?? raw.technicalNotes ?? raw.notes ?? '').trim().slice(0, 1000),
            declarationAccepted: Boolean(raw.declarationAccepted),
            verifiedBy: String(raw.verifiedBy || 'Counter').trim().slice(0, 120),
            shopId: SHARED_SHOP_ID
          };
        };

        // Detect full backup JSON OR standalone FRP JSON (array, keyed list, or single record)
        let incomingFrpRaw: unknown[] | null = null;
        if (Array.isArray(backup)) {
          if (backup.some(looksLikeFrpItem)) {
            incomingFrpRaw = backup;
          }
        } else if (backup && typeof backup === 'object') {
          if (Array.isArray(backup.frpRecords)) incomingFrpRaw = backup.frpRecords;
          else if (Array.isArray(backup.frp_records)) incomingFrpRaw = backup.frp_records;
          else if (Array.isArray(backup.records) && backup.records.some(looksLikeFrpItem)) incomingFrpRaw = backup.records;
          else if (Array.isArray(backup.entries) && backup.entries.some(looksLikeFrpItem)) incomingFrpRaw = backup.entries;
          else if (Array.isArray(backup.data) && backup.data.some(looksLikeFrpItem)) incomingFrpRaw = backup.data;
          else if (Array.isArray(backup.items) && backup.items.some(looksLikeFrpItem)) incomingFrpRaw = backup.items;
          else if (
            !Array.isArray(backup.products) &&
            !Array.isArray(backup.transactions) &&
            !Array.isArray(backup.khataParties) &&
            looksLikeFrpItem(backup)
          ) {
            incomingFrpRaw = [backup];
          }
        }

        const normalizedIncomingFrp = (incomingFrpRaw || [])
          .map((item, idx) => normalizeImportedFrpRecord(item, idx))
          .filter((item): item is FrpRecord => Boolean(item));

        const hasFullSections =
          backup &&
          !Array.isArray(backup) &&
          typeof backup === 'object' &&
          (Array.isArray(backup.products) ||
            Array.isArray(backup.transactions) ||
            Array.isArray(backup.categories) ||
            Array.isArray(backup.khataParties) ||
            Array.isArray(backup.khataEntries) ||
            Array.isArray(backup.shopExpenses) ||
            Array.isArray(backup.gallaClosings) ||
            Array.isArray(backup.repairJobs));

        if (!hasFullSections && normalizedIncomingFrp.length === 0) {
          notify("Invalid backup file format! (गलत बैकअप फाइल फॉर्मेट है)", 'error');
          return;
        }

        // Non-destructive merge by ID so importing a backup NEVER wipes newer local/cloud entries
        const mergeByKey = <T,>(existing: T[], incoming: unknown, keyField: string): T[] => {
          const map = new Map<string, T>();
          existing.forEach((item) => {
            const k = String((item as Record<string, any>)?.[keyField] || '').trim();
            if (k) map.set(k, item);
          });
          if (Array.isArray(incoming)) {
            incoming.forEach((item) => {
              const k = String((item as Record<string, any>)?.[keyField] || '').trim();
              if (k) map.set(k, item as T);
            });
          }
          return Array.from(map.values());
        };

        const objBackup = !Array.isArray(backup) && backup && typeof backup === 'object' ? backup : {};
        const mergedCategories = mergeByKey<Category>(categories as Category[], objBackup.categories, 'key');
        const mergedProducts = mergeByKey<Product>(products as Product[], objBackup.products, 'id');
        const mergedTransactionsBase = mergeByKey<Transaction>(transactions as Transaction[], objBackup.transactions, 'id');
        const mergedFrpRecords = mergeByKey<FrpRecord>(frpRecords as FrpRecord[], normalizedIncomingFrp, 'id');
        const missingFrpTxs = buildMissingFrpTransactions(
          mergedFrpRecords,
          mergedTransactionsBase,
          user?.email || 'Owner'
        );
        const mergedTransactions =
          missingFrpTxs.length > 0
            ? [...missingFrpTxs, ...mergedTransactionsBase].sort(
                (a, b) => (Date.parse(b.date || '') || 0) - (Date.parse(a.date || '') || 0)
              )
            : mergedTransactionsBase;
        const mergedKhataParties = mergeByKey<KhataParty>(khataParties as KhataParty[], objBackup.khataParties, 'id');
        const mergedKhataEntries = mergeByKey<KhataEntry>(khataEntries as KhataEntry[], objBackup.khataEntries, 'id');
        const mergedShopExpenses = mergeByKey<ShopExpense>(shopExpenses as ShopExpense[], objBackup.shopExpenses, 'id');
        const mergedGallaClosings = mergeByKey<GallaClosing>(gallaClosings as GallaClosing[], objBackup.gallaClosings, 'id');
        const mergedRepairJobs = mergeByKey<RepairJob>(repairJobs as RepairJob[], objBackup.repairJobs, 'id');
        const mergedProfile =
          objBackup.shopProfile && typeof objBackup.shopProfile === 'object' ? objBackup.shopProfile : undefined;

        const restored = restoreDatabase(
          mergedCategories,
          mergedProducts,
          mergedTransactions,
          mergedFrpRecords,
          mergedKhataParties,
          mergedKhataEntries,
          mergedShopExpenses,
          mergedGallaClosings,
          mergedRepairJobs,
          mergedProfile
        );

        if (!restored) {
          notify("Backup restore blocked (Owner account required).", 'error');
          return;
        }

        // Immediately push imported records directly to Firestore (bypassing stale tombstones)
        if (isGoogleAuth && user && isOnline) {
          setCloudSyncState('syncing');
          const pushResult = await pushLocalToCloud(
            mergedCategories,
            mergedProducts,
            mergedTransactions,
            mergedFrpRecords,
            mergedKhataParties,
            mergedKhataEntries,
            mergedShopExpenses,
            mergedGallaClosings,
            mergedRepairJobs,
            isOwner ? mergedProfile || shopProfile : undefined,
            undefined,
            () => false,
            { bypassTombstones: true }
          );
          if (pushResult.failedCollections.length > 0) {
            setCloudSyncState('error');
            notify(
              `Backup restored locally, but cloud sync failed for: ${pushResult.failedCollections.join(', ')}`,
              'warning'
            );
          } else {
            setCloudSyncState('synced');
            setTimeout(() => setCloudSyncState('idle'), 2000);
            const frpLabel =
              normalizedIncomingFrp.length > 0
                ? `${normalizedIncomingFrp.length} FRP record(s) `
                : '';
            notify(
              `Imported & saved ${frpLabel}directly to Firestore (${activeFirebaseProjectId || 'shivaji-20469'})!`,
              'success'
            );
          }
        } else {
          notify(
            `Backup merged locally${normalizedIncomingFrp.length > 0 ? ` (${normalizedIncomingFrp.length} FRP record(s))` : ''}! Connect online to save directly to Firestore.`,
            'success'
          );
        }
      } catch {
        notify("Failed to parse backup file! Check if the JSON is valid.", 'error');
      }
    };
    reader.readAsText(file);
  };

  const buildMissingFrpTransactions = useCallback(
    (frpList: FrpRecord[], existingTxs: Transaction[], actorEmail: string): Transaction[] => {
      const existingTxIds = new Set<string>();
      const existingFrpIds = new Set<string>();
      const existingFrpTokens = new Set<string>();

      existingTxs.forEach((t) => {
        if (t?.id) existingTxIds.add(t.id);
        if (t?.frpRecordId) existingFrpIds.add(t.frpRecordId);
        if (t?.id?.startsWith('tx_frp_')) {
          existingFrpIds.add(t.id.slice('tx_frp_'.length));
        }
        const tok = (t?.frpTokenNo || '').trim().toUpperCase();
        if (tok) existingFrpTokens.add(tok);
      });

      const created: Transaction[] = [];
      frpList.forEach((frp) => {
        if (!frp || !frp.id) return;
        const charge = Number(frp.charge) || 0;
        if (charge <= 0 || frp.status === 'Suspicious / Rejected') return;

        const txId = `tx_frp_${frp.id}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
        const normToken = (frp.tokenNo || '').trim().toUpperCase();
        if (
          existingTxIds.has(txId) ||
          existingFrpIds.has(frp.id) ||
          (normToken && existingFrpTokens.has(normToken))
        ) {
          return;
        }

        const displayCustomerName =
          frp.customerType === 'other_shop'
            ? frp.shopName &&
              frp.customerName &&
              frp.shopName.trim().toLowerCase() !== frp.customerName.trim().toLowerCase()
              ? `${frp.shopName} (${frp.customerName})`
              : frp.shopName || frp.customerName
            : frp.customerName;
        const displayCustomerPhone = frp.customerMobile || frp.shopkeeperMobile || '';
        const isPendingUdhaar =
          frp.paymentMode === 'Pending' || (frp.paymentMode as string) === 'Store Credit';

        created.push({
          id: txId,
          type: 'sale',
          productId: 'repairing_frp_service',
          productName: `FRP/Unlock: ${frp.mobileBrand} ${frp.modelName} (${frp.workType})`.slice(0, 250),
          categoryKey: 'repairing',
          quantity: 1,
          unitPrice: Math.min(100000000, charge),
          date: frp.date || new Date().toISOString(),
          customerName: (displayCustomerName || 'Walk-in Customer').slice(0, 150),
          customerPhone: displayCustomerPhone.slice(0, 40),
          paymentMode: (isPendingUdhaar ? 'Store Credit' : frp.paymentMode || 'Cash').slice(0, 64),
          notes: `IMEI: ${maskImei(frp.imei1)}${frp.imei2 ? ' / ' + maskImei(frp.imei2) : ''} • Token: ${frp.tokenNo} • Baseband: ${frp.basebandVersion || 'N/A'}${isPendingUdhaar ? ` | Full Udhaar: ₹${charge}` : ''}`.slice(0, 1000),
          frpRecordId: frp.id,
          frpTokenNo: (frp.tokenNo || '').slice(0, 64),
          shopId: SHARED_SHOP_ID,
          createdBy: actorEmail
        });

        existingTxIds.add(txId);
        existingFrpIds.add(frp.id);
        if (normToken) existingFrpTokens.add(normToken);
      });

      return created;
    },
    []
  );

  const missingFrpSalesList = buildMissingFrpTransactions(
    frpRecords as FrpRecord[],
    transactions as Transaction[],
    user?.email || 'Owner'
  );

  const handleSyncMissingFrpSales = async (): Promise<{ ok: boolean; message: string; createdCount: number }> => {
    if (!isOwner) {
      return { ok: false, createdCount: 0, message: 'Only the Shop Owner can sync missing FRP sales.' };
    }
    const missing = buildMissingFrpTransactions(
      frpRecords as FrpRecord[],
      transactions as Transaction[],
      user?.email || 'Owner'
    );
    if (missing.length === 0) {
      return {
        ok: true,
        createdCount: 0,
        message: 'All FRP records with charges already have linked Dashboard/POS sales transactions.'
      };
    }

    const mergedTxs = [...missing, ...(transactions as Transaction[])].sort(
      (a, b) => (Date.parse(b.date || '') || 0) - (Date.parse(a.date || '') || 0)
    );
    const totalAdded = missing.reduce((sum, t) => sum + (Number(t.unitPrice) || 0), 0);
    const saved = restoreDatabase(undefined, undefined, mergedTxs);
    if (!saved) {
      return { ok: false, createdCount: 0, message: 'Could not save transactions locally.' };
    }

    if (isGoogleAuth && user && isOnline) {
      setCloudSyncState('syncing');
      const pushResult = await pushLocalToCloud(
        [],
        [],
        missing,
        [],
        [],
        [],
        [],
        [],
        [],
        undefined,
        undefined,
        () => false,
        { bypassTombstones: true }
      );
      if (pushResult.failedCollections.length > 0) {
        setCloudSyncState('error');
        return {
          ok: false,
          createdCount: missing.length,
          message: `Created ${missing.length} transaction(s) locally (₹${totalAdded.toLocaleString('en-IN')}), but Firestore sync failed for: ${pushResult.failedCollections.join(', ')}`
        };
      }
      setCloudSyncState('synced');
      setTimeout(() => setCloudSyncState('idle'), 2000);
      return {
        ok: true,
        createdCount: missing.length,
        message: `Created ${missing.length} missing FRP sale transaction(s) (₹${totalAdded.toLocaleString('en-IN')}) & saved to Firestore (${activeFirebaseProjectId || 'shivaji-20469'})!`
      };
    }

    return {
      ok: true,
      createdCount: missing.length,
      message: `Created ${missing.length} missing FRP sale transaction(s) locally (₹${totalAdded.toLocaleString('en-IN')}). Connect online to save to Firestore.`
    };
  };

  const handlePullFrpFromSheet = async (): Promise<{
    ok: boolean;
    message: string;
    sheetUrl?: string;
    addedCount?: number;
    updatedCount?: number;
  }> => {
    if (!isOwner) {
      return {
        ok: false,
        message: 'Only the Shop Owner can pull & restore FRP records from Google Sheet.'
      };
    }

    const res = await pullFrpFromGoogleSheet();
    if (!res.ok) {
      return { ok: false, message: res.message, sheetUrl: res.sheetUrl };
    }
    if (res.records.length === 0) {
      return {
        ok: true,
        message: res.message,
        sheetUrl: res.sheetUrl,
        addedCount: 0,
        updatedCount: 0
      };
    }

    // Non-destructive merge: preserve all existing FRP records & non-empty local fields
    const byId = new Map<string, FrpRecord>();
    const idByToken = new Map<string, string>();
    const idByMobileImei = new Map<string, string>();

    const indexRecord = (rec: FrpRecord) => {
      byId.set(rec.id, rec);
      const tok = (rec.tokenNo || '').trim().toLowerCase();
      if (tok && tok.length >= 4 && !tok.startsWith('test-')) {
        idByToken.set(tok, rec.id);
      }
      const mob = (rec.customerMobile || '').replace(/\D/g, '').slice(-10);
      const imei = (rec.imei1 || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
      if (mob.length >= 10 && imei.length >= 8) {
        idByMobileImei.set(`${mob}_${imei}`, rec.id);
      }
    };

    frpRecords.forEach(indexRecord);

    let addedCount = 0;
    let updatedCount = 0;

    res.records.forEach((incoming) => {
      const tok = (incoming.tokenNo || '').trim().toLowerCase();
      const mob = (incoming.customerMobile || '').replace(/\D/g, '').slice(-10);
      const imei = (incoming.imei1 || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
      const matchedId =
        (byId.has(incoming.id) ? incoming.id : undefined) ||
        (tok && idByToken.get(tok)) ||
        (mob.length >= 10 && imei.length >= 8 ? idByMobileImei.get(`${mob}_${imei}`) : undefined);

      if (matchedId) {
        const existing = byId.get(matchedId)!;
        const pickText = (loc?: string, rem?: string) => (loc && loc.trim() ? loc : rem || '');
        const merged: FrpRecord = {
          ...existing,
          customerName: pickText(existing.customerName, incoming.customerName) || 'Walk-in Customer',
          customerMobile: pickText(existing.customerMobile, incoming.customerMobile),
          customerAadhar: pickText(existing.customerAadhar, incoming.customerAadhar),
          customerAddress: pickText(existing.customerAddress, incoming.customerAddress),
          idProofType: (existing.idProofType || incoming.idProofType) as FrpRecord['idProofType'],
          idProofNumber: pickText(existing.idProofNumber, incoming.idProofNumber),
          customerPhotoUrl: existing.customerPhotoUrl || incoming.customerPhotoUrl,
          fileUrl: existing.fileUrl || incoming.fileUrl,
          slipDriveUrl: existing.slipDriveUrl || incoming.slipDriveUrl,
          docDriveUrl: existing.docDriveUrl || incoming.docDriveUrl,
          docDriveUrls:
            existing.docDriveUrls && existing.docDriveUrls.length > 0
              ? existing.docDriveUrls
              : incoming.docDriveUrls,
          sheetUrl: existing.sheetUrl || incoming.sheetUrl || res.sheetUrl,
          driveSyncStatus: existing.driveSyncStatus || incoming.driveSyncStatus,
          mobileBrand: pickText(existing.mobileBrand, incoming.mobileBrand) || 'Mobile',
          modelName: pickText(existing.modelName, incoming.modelName) || 'Device',
          imei1: pickText(existing.imei1, incoming.imei1),
          imei2: pickText(existing.imei2, incoming.imei2),
          serialNumber: pickText(existing.serialNumber, incoming.serialNumber),
          workType: pickText(existing.workType, incoming.workType) || 'FRP Unlock',
          charge: existing.charge > 0 ? existing.charge : incoming.charge,
          technicianNotes: pickText(existing.technicianNotes, incoming.technicianNotes),
          shopId: SHARED_SHOP_ID
        };
        indexRecord(merged);
        updatedCount += 1;
      } else {
        const toInsert: FrpRecord = {
          ...incoming,
          sheetUrl: incoming.sheetUrl || res.sheetUrl,
          shopId: SHARED_SHOP_ID
        };
        indexRecord(toInsert);
        addedCount += 1;
      }
    });

    const mergedFrpList = Array.from(byId.values()).sort(
      (a, b) => (Date.parse(b.date || '') || 0) - (Date.parse(a.date || '') || 0)
    );

    const missingFromPull = buildMissingFrpTransactions(
      mergedFrpList,
      transactions as Transaction[],
      user?.email || 'Owner'
    );
    const mergedTxsForPull =
      missingFromPull.length > 0
        ? [...missingFromPull, ...(transactions as Transaction[])].sort(
            (a, b) => (Date.parse(b.date || '') || 0) - (Date.parse(a.date || '') || 0)
          )
        : undefined;

    const savedLocally = restoreDatabase(undefined, undefined, mergedTxsForPull, mergedFrpList);
    if (!savedLocally) {
      return { ok: false, message: 'Pull blocked (Owner account required).' };
    }

    if (isGoogleAuth && user && isOnline) {
      setCloudSyncState('syncing');
      const pushResult = await pushLocalToCloud(
        [],
        [],
        missingFromPull,
        mergedFrpList,
        [],
        [],
        [],
        [],
        [],
        undefined,
        undefined,
        () => false,
        { bypassTombstones: true }
      );
      if (pushResult.failedCollections.length > 0) {
        setCloudSyncState('error');
        return {
          ok: false,
          sheetUrl: res.sheetUrl,
          addedCount,
          updatedCount,
          message: `Merged locally (${addedCount} new, ${updatedCount} updated), but Firestore save failed for: ${pushResult.failedCollections.join(', ')}`
        };
      }
      setCloudSyncState('synced');
      setTimeout(() => setCloudSyncState('idle'), 2000);
      const txNote = missingFromPull.length > 0 ? ` + ${missingFromPull.length} linked sale(s)` : '';
      return {
        ok: true,
        sheetUrl: res.sheetUrl,
        addedCount,
        updatedCount,
        message: `Pulled ${res.records.length} row(s) (${addedCount} new, ${updatedCount} merged${txNote}) & saved to Firestore (${activeFirebaseProjectId || 'shivaji-20469'})!`
      };
    }

    return {
      ok: true,
      sheetUrl: res.sheetUrl,
      addedCount,
      updatedCount,
      message: `Merged ${res.records.length} row(s) locally (${addedCount} new, ${updatedCount} updated). Connect online to save to Firestore.`
    };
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
        themeMode={themeMode}
        onSetTheme={handleSetTheme}
      />
    );
  }

  return (
    <div
      className={`min-h-[100dvh] w-full max-w-full overflow-x-hidden ${themeMode === 'midnight' ? 'theme-midnight' : 'theme-charcoal'} flex flex-col relative font-sans transition-colors duration-200`}
      style={{ backgroundColor: 'var(--theme-canvas)', color: 'var(--theme-text)' }}
    >
      {/* Subtle Ambient Elevation Glow */}
      <div
        className="fixed top-0 left-0 w-full h-full pointer-events-none -z-10"
        style={{ background: 'var(--theme-ambient)' }}
      />

      {/* ========================================================= */}
      {/* UNIFIED RESPONSIVE HEADER & TOP NAVIGATION */}
      {/* ========================================================= */}
      <header
        className="sticky top-0 w-full backdrop-blur-md border-b z-40 flex flex-col select-none"
        style={{
          backgroundColor: 'color-mix(in srgb, var(--theme-card) 92%, transparent)',
          borderColor: 'var(--theme-border)',
          boxShadow: 'var(--theme-shadow)'
        }}
      >
        <div className="w-full px-3 sm:px-5 lg:px-6 2xl:px-8 py-2.5 flex items-center justify-between gap-2 min-w-0">
          {/* Logo / Branding */}
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 shrink-0">
            <div
              className="w-9 h-9 2xl:w-10 2xl:h-10 shrink-0 rounded-full flex items-center justify-center overflow-hidden border bg-white"
              style={{
                borderColor: 'var(--theme-accent-border)'
              }}
            >
              <img
                src="./assets/aistudio/00_Original_Master_Logo_a3504ad0.png"
                onError={(e) => {
                  const target = e.currentTarget;
                  if (!target.dataset.fallbackApplied) {
                    target.dataset.fallbackApplied = '1';
                    target.src = './logo.png';
                  }
                }}
                alt="Shivaji Mobile Logo"
                className="w-full h-full object-cover scale-105"
                referrerPolicy="no-referrer"
              />
            </div>
            <div className="min-w-0">
              <h1
                className="text-xs sm:text-sm font-display font-bold tracking-tight uppercase flex items-center gap-1 whitespace-nowrap truncate max-w-[135px] sm:max-w-[175px] 2xl:max-w-[210px]"
                style={{ color: 'var(--theme-text)' }}
              >
                {shopProfile.shopName.toUpperCase() === 'SHIVAJI MOBILE' ? (
                  <>
                    SHIVAJI<span style={{ color: 'var(--theme-accent)' }}>MOBILE</span>
                  </>
                ) : (
                  shopProfile.shopName
                )}
              </h1>
              <p
                className="text-[10px] font-medium hidden sm:block xl:hidden 2xl:block truncate max-w-[200px]"
                style={{ color: 'var(--theme-text-muted)' }}
              >
                {shopProfile.tagline || 'Repair • Accessories • Software'}
              </p>
            </div>
          </div>

          {/* Center Tabs: Smooth Rounded-Full Pills (xl+) */}
          <nav
            className="hidden xl:flex items-center gap-1 p-1 rounded-full border shrink-0"
            style={{
              backgroundColor: 'var(--theme-input)',
              borderColor: 'var(--theme-border)'
            }}
          >
            {[
              { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
              { id: 'inventory', label: 'Inventory', icon: Package },
              { id: 'khata', label: 'Khata', icon: BookOpen },
              {
                id: 'frp',
                label: 'Repairs',
                icon: Wrench,
                badge:
                  repairJobs.filter((j) => j.status !== 'Delivered' && j.status !== 'Cancelled')
                    .length + frpRecords.length
              },
              { id: 'history', label: 'Ledger', icon: History },
              { id: 'marketing', label: 'Marketing', icon: Megaphone }
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className="flex items-center gap-1.5 py-1.5 px-3 2xl:px-3.5 rounded-full transition-all active:scale-[0.96] cursor-pointer whitespace-nowrap text-[11px] 2xl:text-xs font-semibold"
                  style={
                    isActive
                      ? {
                          backgroundColor: 'var(--theme-accent)',
                          color: 'var(--theme-accent-fg)'
                        }
                      : { color: 'var(--theme-text-muted)' }
                  }
                >
                  <Icon size={13} className="shrink-0" />
                  <span>{tab.label}</span>
                  {typeof tab.badge === 'number' && (
                    <span
                      className="text-[10px] px-1.5 py-0.2 rounded-full font-bold tabular-nums"
                      style={
                        isActive
                          ? { backgroundColor: 'rgba(0,0,0,0.16)', color: 'var(--theme-accent-fg)' }
                          : { backgroundColor: 'var(--theme-accent-soft)', color: 'var(--theme-accent)' }
                      }
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right Actions (Auth, Owner/Lock, and Desktop Sync/Theme Tools) */}
          <div className="flex items-center gap-1.5 2xl:gap-2 shrink-0">
            {/* Live Header Sync Status Pill ('🟢 Cloud Synced' / '🟡 Offline (X Pending)') */}
            {(() => {
              const combinedSyncErr = syncError || authError;
              const hasHardSyncError = cloudSyncState === 'error' || !!combinedSyncErr;
              const isOfflineOrLocal = !isOnline || fbOfflineDegraded || fbFromCache || !isGoogleAuth;
              const hasQueuedPending = totalPendingSyncCount > 0;
              const isYellowState = isOfflineOrLocal || hasQueuedPending;
              const isSyncing = !isOfflineOrLocal && cloudSyncState === 'syncing';
              const lowerErr = (combinedSyncErr || '').toLowerCase();
              const shortErrLabel = lowerErr.includes('unauthorized')
                ? 'Domain Blocked'
                : lowerErr.includes('permission')
                ? 'Permission Denied'
                : 'Sync Issue — Tap';

              const pillStyle: React.CSSProperties = hasHardSyncError
                ? {
                    backgroundColor: 'var(--theme-negative-soft)',
                    borderColor: 'var(--theme-negative-border)',
                    color: 'var(--theme-negative)'
                  }
                : isYellowState
                ? {
                    backgroundColor: 'rgba(250, 204, 21, 0.12)',
                    borderColor: 'rgba(250, 204, 21, 0.34)',
                    color: '#FDE047'
                  }
                : {
                    backgroundColor: 'var(--theme-positive-soft)',
                    borderColor: 'var(--theme-positive-border)',
                    color: 'var(--theme-positive)'
                  };

              const statusEmoji = hasHardSyncError ? '🔴' : isYellowState ? '🟡' : '🟢';
              const desktopText = hasHardSyncError
                ? shortErrLabel
                : isOfflineOrLocal
                ? `Offline (${totalPendingSyncCount} Pending)`
                : isSyncing
                ? hasQueuedPending
                  ? `Syncing (${totalPendingSyncCount} Pending)`
                  : 'Cloud Syncing...'
                : hasQueuedPending
                ? `Pending (${totalPendingSyncCount})`
                : 'Cloud Synced';

              const compactText = hasHardSyncError
                ? 'Retry'
                : isOfflineOrLocal
                ? `Offline (${totalPendingSyncCount})`
                : hasQueuedPending
                ? `Sync (${totalPendingSyncCount})`
                : 'Synced';

              const tooltipText = hasHardSyncError
                ? combinedSyncErr || 'Cloud Sync issue — Tap to retry'
                : isOfflineOrLocal
                ? `Offline Mode (${totalPendingSyncCount} pending) — Changes & deletes are queued locally and sync automatically when online`
                : hasQueuedPending
                ? `${totalPendingSyncCount} local change(s)/delete(s) queued for Cloud Firestore (Tap to sync now)`
                : 'Cloud Synced — All records & deletes synced across devices (Tap to verify)';

              return (
                <button
                  type="button"
                  onClick={handleManualCloudSync}
                  disabled={cloudSyncState === 'syncing'}
                  className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 border rounded-full transition-opacity hover:opacity-90 cursor-pointer shrink-0 whitespace-nowrap text-[11px] font-semibold"
                  style={pillStyle}
                  title={tooltipText}
                >
                  <span className="text-[9px] leading-none" aria-hidden="true">{statusEmoji}</span>
                  <span className="hidden lg:inline">{desktopText}</span>
                  <span className="lg:hidden">{compactText}</span>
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

            {/* SLEEK PILL THEME SWITCHER: Charcoal Gold vs Midnight Sky */}
            <div
              className="hidden sm:flex items-center p-0.5 rounded-full border select-none shrink-0"
              style={{
                backgroundColor: 'var(--theme-input)',
                borderColor: 'var(--theme-border)'
              }}
              title="Switch Theme: Charcoal Gold vs Midnight Sky"
            >
              <button
                type="button"
                onClick={() => handleSetTheme('charcoal')}
                className="flex items-center gap-1 px-2 2xl:px-2.5 py-1 rounded-full transition-all cursor-pointer text-[10px] font-semibold"
                style={
                  themeMode === 'charcoal'
                    ? { backgroundColor: '#F8B88B', color: '#18181B' }
                    : { color: 'var(--theme-text-muted)' }
                }
                title="Charcoal Gold — Luxury Matte Dark Theme"
              >
                <Sparkles size={11} />
                <span className="hidden 2xl:inline">Charcoal Gold</span>
              </button>
              <button
                type="button"
                onClick={() => handleSetTheme('midnight')}
                className="flex items-center gap-1 px-2 2xl:px-2.5 py-1 rounded-full transition-all cursor-pointer text-[10px] font-semibold"
                style={
                  themeMode === 'midnight'
                    ? { backgroundColor: '#38BDF8', color: '#0B132B' }
                    : { color: 'var(--theme-text-muted)' }
                }
                title="Midnight Sky — Navy & Ocean Sky Theme"
              >
                <Moon size={11} />
                <span className="hidden 2xl:inline">Midnight Sky</span>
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
          {/* Mobile Live Sync Status Pill ('🟢 Cloud Synced' / '🟡 Offline (X Pending)') */}
          {(() => {
            const combinedSyncErr = syncError || authError;
            const hasHardSyncError = cloudSyncState === 'error' || !!combinedSyncErr;
            const isOfflineOrLocal = !isOnline || fbOfflineDegraded || fbFromCache || !isGoogleAuth;
            const hasQueuedPending = totalPendingSyncCount > 0;
            const isYellowState = isOfflineOrLocal || hasQueuedPending;
            const lowerErr = (combinedSyncErr || '').toLowerCase();
            const shortErrLabel = lowerErr.includes('unauthorized')
              ? 'Domain Blocked'
              : lowerErr.includes('permission')
              ? 'Permission Denied'
              : 'Sync Issue';
            const pillStyle: React.CSSProperties = hasHardSyncError
              ? {
                  backgroundColor: 'var(--theme-negative-soft)',
                  borderColor: 'var(--theme-negative-border)',
                  color: 'var(--theme-negative)'
                }
              : isYellowState
              ? {
                  backgroundColor: 'rgba(250, 204, 21, 0.12)',
                  borderColor: 'rgba(250, 204, 21, 0.34)',
                  color: '#FDE047'
                }
              : {
                  backgroundColor: 'var(--theme-positive-soft)',
                  borderColor: 'var(--theme-positive-border)',
                  color: 'var(--theme-positive)'
                };

            return (
              <button
                type="button"
                onClick={handleManualCloudSync}
                disabled={cloudSyncState === 'syncing'}
                className="flex items-center gap-1.5 px-2.5 py-1 border rounded-full min-w-0 cursor-pointer text-[10px] font-semibold transition-opacity hover:opacity-90"
                style={pillStyle}
                title={
                  hasHardSyncError
                    ? combinedSyncErr || 'Cloud Sync issue — Tap to retry'
                    : isOfflineOrLocal
                    ? `Offline (${totalPendingSyncCount} pending) — Auto-syncs when online`
                    : hasQueuedPending
                    ? `${totalPendingSyncCount} pending change(s)/delete(s) — Tap to sync`
                    : 'Cloud Synced across devices'
                }
              >
                <span className="text-[9px] leading-none shrink-0" aria-hidden="true">
                  {hasHardSyncError ? '🔴' : isYellowState ? '🟡' : '🟢'}
                </span>
                <span className="truncate">
                  {hasHardSyncError
                    ? shortErrLabel
                    : isOfflineOrLocal
                    ? `Offline (${totalPendingSyncCount} Pending)`
                    : cloudSyncState === 'syncing'
                    ? hasQueuedPending
                      ? `Syncing (${totalPendingSyncCount} Pending)`
                      : 'Cloud Syncing...'
                    : hasQueuedPending
                    ? `Pending (${totalPendingSyncCount})`
                    : 'Cloud Synced'}
                </span>
              </button>
            );
          })()}

          {/* Mobile Quick Actions: Shop Profile + Install App + Theme Switcher */}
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
            <div
              className="flex items-center p-0.5 rounded-full border select-none shrink-0"
              style={{
                backgroundColor: 'var(--theme-input)',
                borderColor: 'var(--theme-border)'
              }}
              title="Switch Theme: Charcoal Gold vs Midnight Sky"
            >
              <button
                type="button"
                onClick={() => handleSetTheme('charcoal')}
                className="flex items-center gap-1 px-2.5 py-0.5 rounded-full transition-all cursor-pointer text-[10px] font-semibold"
                style={
                  themeMode === 'charcoal'
                    ? { backgroundColor: '#F8B88B', color: '#18181B' }
                    : { color: 'var(--theme-text-muted)' }
                }
              >
                <Sparkles size={10} />
                <span>Charcoal</span>
              </button>
              <button
                type="button"
                onClick={() => handleSetTheme('midnight')}
                className="flex items-center gap-1 px-2.5 py-0.5 rounded-full transition-all cursor-pointer text-[10px] font-semibold"
                style={
                  themeMode === 'midnight'
                    ? { backgroundColor: '#38BDF8', color: '#0B132B' }
                    : { color: 'var(--theme-text-muted)' }
                }
              >
                <Moon size={10} />
                <span>Midnight</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* ========================================================= */}
      {/* MAIN CONTENT WORKSPACE AREA (Expanded Desktop Canvas) */}
      {/* ========================================================= */}
      <div className="flex-1 flex flex-col min-w-0 max-w-none w-full px-2.5 sm:px-6 md:px-8 lg:px-10 py-2.5 sm:py-4">

        {/* Slim Unified Telemetry Strip (Crisp Commercial Light & Matte Dark) */}
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl px-3 sm:px-4 py-2 mb-2.5 shadow-xs dark:shadow-none">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-1.5 lg:gap-3">
            {/* Group 1: Today Sales + Low Stock + Mobile Clock */}
            <div className="flex flex-wrap items-center justify-between lg:justify-start gap-x-2 gap-y-1 sm:gap-3 min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 sm:gap-3 min-w-0">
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

                {isAdmin && todayStats.todayKhataCollected > 0 && (
                  <>
                    <span className="h-3.5 w-px bg-slate-200 dark:bg-slate-800 shrink-0" />
                    <button
                      type="button"
                      onClick={() => setActiveTab('history')}
                      className="flex items-center gap-1 text-[11px] font-mono text-emerald-700 dark:text-emerald-400 hover:opacity-85 transition-opacity cursor-pointer shrink-0"
                      title="Khata Vasooli collected today (not double-counted in Today Sales)"
                    >
                      <span className="text-[10px] uppercase tracking-wide opacity-80">Khata In</span>
                      <span className="font-bold tabular-nums">
                        +₹{todayStats.todayKhataCollected.toLocaleString('en-IN')}
                      </span>
                    </button>
                  </>
                )}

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
        <main className="flex-1 min-w-0 bg-slate-100/70 dark:bg-[#0D121F] border border-slate-200 dark:border-slate-800 rounded-[20px] sm:rounded-[24px] shadow-sm dark:shadow-2xl flex flex-col overflow-hidden min-h-[500px]">

          {/* Core View Canvas Container */}
          <div className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden px-2.5 sm:px-5 py-3 sm:py-4 space-y-4 pb-24 xl:pb-4">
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
                brandingSettings={brandingSettings}
                onUpdateQuickRepairItems={updateQuickRepairItems}
                onExportFullBackup={handleExportBackup}
                onImportFullBackup={handleImportBackup}
                // Phase 2 Ready Repair Jobs on Home
                repairJobs={repairJobs}
                updateRepairJob={updateRepairJob}
                addFrpRecord={addFrpRecord}
                updateFrpRecord={updateFrpRecord}
                khataParties={khataParties}
                khataEntries={khataEntries}
                onAddKhataEntry={addKhataEntry}
                addNewCategory={addNewCategory}
                updateCategory={updateCategory}
                deleteCategory={deleteCategory}
                addCategorySubTag={addCategorySubTag}
                renameCategorySubTag={renameCategorySubTag}
                deleteCategorySubTag={deleteCategorySubTag}
                onOpenFrpRegister={handleOpenFrpRegister}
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
                  brandingSettings={brandingSettings}
                  onUpdateShopUpiId={updateShopUpiId}
                  onUpdateShopProfile={updateShopProfile}
                  onUpdateBrandingSettings={updateBrandingSettings}
                  onAddParty={addKhataParty}
                  onUpdateParty={updateKhataParty}
                  onDeleteParty={deleteKhataParty}
                  onAddEntry={addKhataEntry}
                  onUpdateEntry={updateKhataEntry}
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
                  brandingSettings={brandingSettings}
                  products={products}
                  categories={categories}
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
                  khataParties={khataParties}
                  khataEntries={khataEntries}
                  pendingFrpDriveCount={pendingFrpDriveCount}
                  pendingFrpPreviews={pendingFrpPreviews}
                  retryFrpDriveSync={retryFrpDriveSync}
                  uploadFrpSlipToDrive={uploadFrpSlipToDrive}
                  onPullFrpFromSheet={isOwner ? handlePullFrpFromSheet : undefined}
                  missingFrpSalesCount={isOwner ? missingFrpSalesList.length : 0}
                  onSyncMissingFrpSales={isOwner ? handleSyncMissingFrpSales : undefined}
                  initialSubTab={serviceHubSubTab}
                  autoOpenNewFrpNonce={frpAutoOpenNonce}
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
                  upsertProductsFromSheet={upsertProductsFromSheet}
                  addNewCategory={addNewCategory}
                  updateCategory={updateCategory}
                  deleteCategory={deleteCategory}
                  addCategorySubTag={addCategorySubTag}
                  renameCategorySubTag={renameCategorySubTag}
                  deleteCategorySubTag={deleteCategorySubTag}
                  onOpenFrpRegister={handleOpenFrpRegister}
                  addTransaction={addTransaction}
                  selectedProductForEdit={selectedProductForEdit}
                  clearSelectedProductForEdit={clearSelectedProductForEdit}
                />
              )}

              {activeTab === 'history' && (
                <HistoryView
                  isAdmin={isAdmin}
                  transactions={transactions}
                  khataEntries={khataEntries}
                  categories={categories}
                  products={products}
                  shopUpiId={shopUpiId}
                  shopProfile={shopProfile}
                  brandingSettings={brandingSettings}
                  deleteTransaction={deleteTransaction}
                  deleteKhataEntry={deleteKhataEntry}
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
                  shopProfile={shopProfile}
                  brandingSettings={brandingSettings}
                />
              )}
            </Suspense>
          </div>
        </main>
      </div>

      {/* ========================================================= */}
      {/* FLOATING '+' QUICK BILLING ACTION BUTTON */}
      {/* ========================================================= */}
      {activeTab !== 'dashboard' && (
        <button
          type="button"
          onClick={handleOpenNewBill}
          title="Quick New Sale / Bill (F2)"
          aria-label="New Quick Sale"
          className="theme-accent-btn fixed bottom-20 xl:bottom-6 right-4 sm:right-6 z-40 w-12 h-12 rounded-full flex items-center justify-center shadow-xl active:scale-95 transition-transform cursor-pointer"
        >
          <Plus size={22} strokeWidth={2.5} />
        </button>
      )}

      {/* ========================================================= */}
      {/* MOBILE & TABLET BOTTOM NAVIGATION BAR (Visible below xl) */}
      {/* ========================================================= */}
      <nav
        className="xl:hidden fixed bottom-2.5 inset-x-2 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[540px] backdrop-blur-lg border py-1.5 px-2 flex justify-around items-center select-none z-40 rounded-full"
        style={{
          backgroundColor: 'color-mix(in srgb, var(--theme-card) 95%, transparent)',
          borderColor: 'var(--theme-border)',
          boxShadow: 'var(--theme-shadow)'
        }}
      >
        {[
          { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
          { id: 'inventory', label: 'Stock', icon: Package },
          { id: 'khata', label: 'Khata', icon: BookOpen },
          { id: 'frp', label: 'Repairs', icon: Wrench },
          { id: 'history', label: 'Ledger', icon: History },
          { id: 'marketing', label: 'Market', icon: Megaphone }
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className="flex flex-col items-center gap-0.5 py-1 px-2 rounded-full transition-all active:scale-[0.95] relative min-w-0 cursor-pointer"
              style={{ color: isActive ? 'var(--theme-accent)' : 'var(--theme-text-muted)' }}
            >
              <div
                className="p-1.5 rounded-full transition-colors"
                style={
                  isActive
                    ? {
                        backgroundColor: 'var(--theme-accent)',
                        color: 'var(--theme-accent-fg)'
                      }
                    : undefined
                }
              >
                <Icon size={16} />
              </div>
              <span className="text-[9px] font-semibold tracking-tight">{tab.label}</span>
            </button>
          );
        })}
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
            brandingSettings={brandingSettings}
            frpRecords={frpRecords}
            backupSummary={{
              products: products.length,
              transactions: transactions.length,
              frp: frpRecords.length,
              khataParties: khataParties.length,
              khataEntries: khataEntries.length,
              repairJobs: repairJobs.length,
              projectId: activeFirebaseProjectId
            }}
            onExportBackup={handleExportBackup}
            onImportBackup={handleImportBackup}
            recycleBin={recycleBin}
            snapshots={snapshots}
            onRestoreFromRecycleBin={async (binId) => {
              const res = await restoreFromRecycleBin(binId);
              if (res.ok) {
                notify(`Restored "${res.label}" and synced to Firestore!`, 'success');
              } else {
                notify('Could not restore item from Recycle Bin.', 'error');
              }
            }}
            onRemoveFromRecycleBin={async (binId) => {
              const ok = await permanentlyDeleteFromRecycleBin(binId);
              if (ok) {
                notify('Removed item from Recycle Bin.', 'info');
              }
            }}
            onRestoreFromSnapshot={async (snapshotId) => {
              const ok = await restoreFromSnapshot(snapshotId);
              if (ok) {
                notify('Restored local backup snapshot!', 'success');
              } else {
                notify('Could not restore snapshot.', 'error');
              }
            }}
            onSave={(updated, nextBranding) => {
              updateShopProfile(updated);
              if (nextBranding) {
                updateBrandingSettings(nextBranding);
              }
              notify('Bill & branding settings saved and synced across all receipts!', 'success');
            }}
            onClose={() => setShowShopProfileModal(false)}
          />
        )}
      </Suspense>
    </div>
  );
}
