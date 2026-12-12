import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Banknote,
  Bell,
  BookOpen,
  Building2,
  CalendarClock,
  CalendarOff,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Cpu,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  GitBranch,
  Globe,
  HardDriveUpload,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Package,
  PackageCheck,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Sun,
  TrendingUp,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { api, getApiActorHeaders, getApiTenantId, getCompanyDeviceUid, setApiActor, setApiTenant, setAuthToken } from './api';
import { AdminModule, DEFAULT_RBAC_MATRIX } from './components/AdminModule';
import { AssetsVehiclesModule } from './components/AssetsVehiclesModule';
import { AttendanceModule } from './components/AttendanceModule';
import { ChatModule } from './components/ChatModule';
import { CompanyDeviceGateModal } from './components/CompanyDeviceGateModal';
import { CompanyFormsModule } from './components/CompanyFormsModule';
import { DashboardModule } from './components/DashboardModule';
import { DevicesModule } from './components/DevicesModule';
import { DownloadCenterModule } from './components/DownloadCenterModule';
import { FinanceModule } from './components/FinanceModule';
import { GatePassModule } from './components/GatePassModule';
import { HrPayrollModule } from './components/HrPayrollModule';
import { LeaveModule } from './components/LeaveModule';
import { LoginScreen } from './components/LoginScreen';
import { OperationsCenterModule } from './components/OperationsCenterModule';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { ReportsModule } from './components/ReportsModule';
import { SalaryModule } from './components/SalaryModule';
import { SalesCrmModule } from './components/SalesCrmModule';
import { SchedulingModule } from './components/SchedulingModule';
import { SecretaryModule } from './components/SecretaryModule';
import { SupplyChainModule, type SupplyChainTab } from './components/SupplyChainModule';
import { ALL_COMPANY_FORMS } from './data/companyFormsCatalog';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { useRealtimeWS, type WsEventPayload } from './hooks/useRealtimeWS';
import { LanguageSwitcher, WorkspaceTranslationBar, useI18n } from './i18n/I18nProvider';
import { getPendingQueue, setOfflineSyncKey, syncQueuedMutations } from './offline/syncEngine';
import { signOutFirebase, subscribeFirebaseAuth, testConnection } from './lib/firebase';
import { ensureSignedInFirebaseUserDocument, flushCloudSyncQueue } from './lib/firebaseSync';
import {
  getCurrentSupabaseUser,
  getSupabaseSession,
  signOutSupabase,
  subscribeSupabaseAuth,
} from './lib/supabaseClient.js';
import type {
  AuthSessionResponse,
  CompanyDeviceSecurityStatus,
  CompanySettings,
  DashboardSummary,
  GlobalSearchResult,
  ModuleKey,
  NotificationItem,
  PlatformConfig,
  TenantRecord,
  UserAccount,
  UserRole,
} from './types';
import {
  translateUi,
  type AppLang,
} from './utils/ethiopianCalendar';
import {
  parsePlatformConfig,
  setCustomApprovingDepartmentsGlobal,
} from './utils/platformConfig';
import { installGlobalBeforePrintFit } from './utils/printFit';

const ALL_MODULE_KEYS: ModuleKey[] = [
  'dashboard',
  'approvals',
  'admin',
  'hr',
  'devices',
  'attendance',
  'scheduling',
  'leave',
  'salary',
  'payroll',
  'secretary',
  'company-forms',
  'gate-pass',
  'materials',
  'material-requests',
  'grn',
  'gin',
  'procurement',
  'purchasing',
  'sales-crm',
  'finance',
  'assets',
  'vehicles',
  'reports',
  'chat',
  'audit',
  'sync',
  'download',
];

const VALID_LANGS: AppLang[] = ['en', 'am', 'om', 'ti', 'ar', 'zh'];

function getAllowedModules(
  role: UserRole,
  rbacMatrixJson?: string,
  platformConfig?: PlatformConfig
): ModuleKey[] {
  const disabledSet = new Set<ModuleKey>(platformConfig?.disabled_modules || []);

  // System Administrator always sees every module across all tenants & can customize everything
  if (role === 'System Administrator') {
    return ALL_MODULE_KEYS;
  }

  let base: ModuleKey[] = DEFAULT_RBAC_MATRIX[role] || ['dashboard', 'chat'];
  if (rbacMatrixJson) {
    try {
      const parsed = JSON.parse(rbacMatrixJson) as Partial<Record<UserRole, ModuleKey[]>>;
      const configured = parsed?.[role];
      if (Array.isArray(configured) && configured.length > 0) {
        const filtered = configured.filter((k) => ALL_MODULE_KEYS.includes(k));
        if (role !== 'Viewer') {
          if (
            !filtered.includes('company-forms') &&
            (role === 'Super Administrator' ||
              role === 'Company Owner' ||
              role === 'General Manager' ||
              filtered.includes('secretary') ||
              filtered.includes('hr') ||
              filtered.includes('attendance'))
          ) {
            filtered.push('company-forms');
          }
          if (
            !filtered.includes('gate-pass') &&
            (role === 'Super Administrator' ||
              role === 'Company Owner' ||
              role === 'General Manager' ||
              role === 'Security Supervisor' ||
              filtered.includes('hr') ||
              filtered.includes('materials'))
          ) {
            filtered.push('gate-pass');
          }
        }
        base = filtered;
      }
    } catch {
      // fall back to default RBAC matrix
    }
  }

  return base.filter((k) => {
    if (k === 'dashboard') return true;
    if (k === 'admin' && role === 'Super Administrator') return true;
    return !disabledSet.has(k);
  });
}

interface NavGroup {
  labelKey: string;
  fallbackGroupLabel: string;
  items: Array<{ key: ModuleKey; fallbackLabel: string; icon: React.ReactNode }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    labelKey: 'group_command',
    fallbackGroupLabel: 'Command & Overview',
    items: [
      { key: 'dashboard', fallbackLabel: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
      { key: 'approvals', fallbackLabel: 'Approvals & Alerts', icon: <Bell className="w-4 h-4" /> },
      { key: 'reports', fallbackLabel: 'Corporate Reports & Exports', icon: <FileSpreadsheet className="w-4 h-4" /> },
    ],
  },
  {
    labelKey: 'group_hr_admin',
    fallbackGroupLabel: 'HR, Attendance & Admin',
    items: [
      { key: 'admin', fallbackLabel: 'System & Company Admin', icon: <Settings className="w-4 h-4" /> },
      { key: 'hr', fallbackLabel: 'HR & Staff ID Cards', icon: <Users className="w-4 h-4" /> },
      { key: 'devices', fallbackLabel: 'Device Connections', icon: <Cpu className="w-4 h-4" /> },
      { key: 'attendance', fallbackLabel: 'Attendance Register & OT', icon: <Clock className="w-4 h-4" /> },
      { key: 'scheduling', fallbackLabel: 'Staff Scheduling & Shifts', icon: <CalendarClock className="w-4 h-4" /> },
      { key: 'leave', fallbackLabel: 'Leave Management', icon: <CalendarOff className="w-4 h-4" /> },
      { key: 'salary', fallbackLabel: 'Salary Management', icon: <Banknote className="w-4 h-4" /> },
      { key: 'payroll', fallbackLabel: 'Payroll & Ethiopian Tax', icon: <Wallet className="w-4 h-4" /> },
      { key: 'secretary', fallbackLabel: 'Secretary & A4 Documents', icon: <FileText className="w-4 h-4" /> },
      { key: 'company-forms', fallbackLabel: 'Company Forms & Evaluations', icon: <ClipboardCheck className="w-4 h-4" /> },
      { key: 'gate-pass', fallbackLabel: 'Single-Use Gate Pass', icon: <ShieldCheck className="w-4 h-4" /> },
    ],
  },
  {
    labelKey: 'group_inventory',
    fallbackGroupLabel: 'Inventory & Supply Chain',
    items: [
      { key: 'materials', fallbackLabel: 'Materials', icon: <Package className="w-4 h-4" /> },
      { key: 'material-requests', fallbackLabel: 'Materials Request', icon: <ClipboardList className="w-4 h-4" /> },
      { key: 'grn', fallbackLabel: 'Goods Receiving (GRN)', icon: <PackageCheck className="w-4 h-4" /> },
      { key: 'gin', fallbackLabel: 'Issuing (GIN) & Audit', icon: <FileCheck2 className="w-4 h-4" /> },
      { key: 'procurement', fallbackLabel: 'Procurement', icon: <ShoppingBag className="w-4 h-4" /> },
      { key: 'purchasing', fallbackLabel: 'Purchasing', icon: <ShoppingCart className="w-4 h-4" /> },
    ],
  },
  {
    labelKey: 'group_commercial',
    fallbackGroupLabel: 'Commercial, Finance & Fleet',
    items: [
      { key: 'sales-crm', fallbackLabel: 'Sales & CRM', icon: <TrendingUp className="w-4 h-4" /> },
      { key: 'finance', fallbackLabel: 'Finance & Accounting', icon: <BookOpen className="w-4 h-4" /> },
      { key: 'assets', fallbackLabel: 'Uniforms & Assets', icon: <Shield className="w-4 h-4" /> },
      { key: 'vehicles', fallbackLabel: 'Vehicles & Maintenance', icon: <Truck className="w-4 h-4" /> },
    ],
  },
  {
    labelKey: 'group_collab',
    fallbackGroupLabel: 'Collaboration & System',
    items: [
      { key: 'chat', fallbackLabel: 'Internal Corporate Chat', icon: <MessageSquare className="w-4 h-4" /> },
      { key: 'audit', fallbackLabel: 'Immutable Audit Trail', icon: <Activity className="w-4 h-4" /> },
      { key: 'sync', fallbackLabel: 'Synchronization Center', icon: <HardDriveUpload className="w-4 h-4" /> },
      { key: 'download', fallbackLabel: 'Download App', icon: <Smartphone className="w-4 h-4" /> },
    ],
  },
];

const MODULE_I18N_KEYS: Record<ModuleKey, string> = {
  dashboard: 'nav.dashboard',
  approvals: 'nav.approvals',
  admin: 'nav.admin',
  hr: 'nav.hr',
  devices: 'nav.devices',
  attendance: 'nav.attendance',
  scheduling: 'nav.scheduling',
  leave: 'nav.leave',
  salary: 'nav.salary',
  payroll: 'nav.payroll',
  secretary: 'nav.secretary',
  'company-forms': 'nav.companyForms',
  'gate-pass': 'nav.gatePass',
  materials: 'nav.materials',
  'material-requests': 'nav.materialRequests',
  grn: 'nav.grn',
  gin: 'nav.gin',
  procurement: 'nav.procurement',
  purchasing: 'nav.purchasing',
  'sales-crm': 'nav.salesCrm',
  finance: 'nav.finance',
  assets: 'nav.assets',
  vehicles: 'nav.vehicles',
  reports: 'nav.reports',
  chat: 'nav.chat',
  audit: 'nav.audit',
  sync: 'nav.sync',
  download: 'nav.download',
};

const NAV_GROUP_I18N_KEYS: Record<string, string> = {
  group_command: 'nav.group.executive',
  group_hr_admin: 'nav.group.workforce',
  group_inventory: 'nav.group.supply',
  group_commercial: 'nav.group.finance',
  group_collab: 'nav.group.collab',
};

const MODULE_TITLES: Record<ModuleKey, string> = {
  dashboard: 'Dashboard',
  approvals: 'Approvals & Notifications',
  admin: 'System Administrator & Company Governance',
  hr: 'Human Resources, Registration Format & QR Staff IDs',
  devices: 'Device Connections Management',
  attendance: 'Attendance Register & Overtime Multipliers',
  scheduling: 'Staff Scheduling, 3/4-Shift Management & Dept Timetables',
  leave: 'Leave Management',
  salary: 'Staff Salary Management, Grades & Allowances',
  payroll: 'Payroll, Bonus & Ethiopian Statutory Tax Rules',
  secretary: 'Secretary Department & A4 Official Company Documents',
  'company-forms': 'Complete Company Forms (17 Departments) & Staff Evaluation',
  'gate-pass': 'Single-Use Security Gate Pass & Exit Control',
  materials: 'Materials Master Catalog & Movements',
  'material-requests': 'Materials Request',
  grn: 'Goods Receiving (GRN)',
  gin: 'Issuing (GIN) & Audit',
  procurement: 'Procurement & RFQ Tenders',
  purchasing: 'Purchasing Orders',
  'sales-crm': 'Sales & CRM',
  finance: 'Finance & Double-Entry Accounting',
  assets: 'Staff Uniforms, PPE & Company Assets',
  vehicles: 'Fleet Vehicles & Maintenance Log',
  reports: 'Corporate Reports & Data Exports',
  chat: 'Internal Corporate Chat',
  audit: 'Immutable Security & Activity Audit Trail',
  sync: 'Synchronization Center, Biometric Security & Backup',
  download: 'Download Seven Sunday ETMS App',
};

const SUPPLY_CHAIN_KEYS: ModuleKey[] = [
  'materials',
  'material-requests',
  'grn',
  'gin',
  'procurement',
  'purchasing',
];

const LEGACY_SESSION_KEY = 'seven_sunday_session_user';
const THEME_KEY = 'seven_sunday_theme';
const LANG_KEY = 'seven_sunday_lang';

export default function App() {
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [authMethod, setAuthMethod] = useState<string>('password');
  const [encryptedSyncKey, setEncryptedSyncKey] = useState<string | null>(null);

  const [tenants, setTenants] = useState<TenantRecord[]>([]);
  const [activeTenantId, setActiveTenantId] = useState<number>(() => getApiTenantId());
  const [tenantRefreshKey, setTenantRefreshKey] = useState(0);

  const [company, setCompany] = useState<CompanySettings | null>(null);
  const [publicDownloadRoute, setPublicDownloadRoute] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.location.pathname === '/download';
  });
  const [activeModule, setActiveModule] = useState<ModuleKey>(() => {
    if (typeof window === 'undefined') return 'dashboard';
    if (window.location.pathname === '/download') return 'download';
    const mod = new URLSearchParams(window.location.search).get('module') as ModuleKey | null;
    return mod && ALL_MODULE_KEYS.includes(mod) ? mod : 'dashboard';
  });
  const [supplySubTab, setSupplySubTab] = useState<SupplyChainTab>('materials');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const {
    lang: i18nLang,
    dir: i18nDir,
    setLanguage: setI18nLanguage,
    syncUserLanguagePreference,
    triggerDomScan,
    t,
  } = useI18n();
  const lang: AppLang = useMemo(() => {
    if (i18nLang.startsWith('zh')) return 'zh';
    if (VALID_LANGS.includes(i18nLang as AppLang)) return i18nLang as AppLang;
    return 'en';
  }, [i18nLang]);

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(THEME_KEY) === 'dark';
    } catch {
      return false;
    }
  });
  const [globalSearch, setGlobalSearch] = useState('');
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [dbSearchResults, setDbSearchResults] = useState<GlobalSearchResult[]>([]);
  const [searchingDb, setSearchingDb] = useState(false);
  const [lastWsEvent, setLastWsEvent] = useState<WsEventPayload | null>(null);
  const [pendingQueueCount, setPendingQueueCount] = useState(0);
  const [companyDeviceStatus, setCompanyDeviceStatus] = useState<CompanyDeviceSecurityStatus | null>(null);

  const isOnline = useOnlineStatus();

  const handleChangeLang = useCallback(
    (nextLang: string) => {
      void setI18nLanguage(nextLang);
      try {
        localStorage.setItem(LANG_KEY, nextLang);
      } catch {
        // ignore
      }
    },
    [setI18nLanguage]
  );

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
      localStorage.setItem(THEME_KEY, 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem(THEME_KEY, 'light');
    }
  }, [darkMode]);

  useEffect(() => {
    if (SUPPLY_CHAIN_KEYS.includes(activeModule)) {
      setSupplySubTab(activeModule as SupplyChainTab);
    }
  }, [activeModule]);

  const platformConfig = useMemo<PlatformConfig>(
    () => parsePlatformConfig(company?.platform_config),
    [company?.platform_config]
  );

  // Sync Platform Customizer CSS tokens, Browser Title, and Global Approving Departments
  useEffect(() => {
    setCustomApprovingDepartmentsGlobal(platformConfig.custom_approving_departments);
    document.documentElement.style.setProperty('--ss-primary', platformConfig.primary_color || '#087CEB');
    document.documentElement.style.setProperty('--ss-secondary', platformConfig.secondary_color || '#18243A');
    document.documentElement.style.setProperty('--ss-accent', platformConfig.accent_color || '#38BDF8');
    if (platformConfig.platform_title || company?.brand_name) {
      document.title = platformConfig.platform_title || company?.brand_name || 'Seven Sunday ETMS';
      triggerDomScan();
    }
  }, [platformConfig, company?.brand_name, triggerDomScan]);

  // Ensure switching modules on the left sidebar or refreshing dashboard/tenant data always triggers right-side translation
  useEffect(() => {
    if (!currentUser || i18nLang === 'en') return;
    triggerDomScan();
    const timer = window.setTimeout(() => {
      triggerDomScan();
    }, 350);
    return () => window.clearTimeout(timer);
  }, [currentUser, activeModule, activeTenantId, tenantRefreshKey, i18nLang, summary, triggerDomScan]);

  const refreshQueueCount = useCallback(async () => {
    const q = await getPendingQueue();
    setPendingQueueCount(q.length);
  }, []);

  const refreshTenants = useCallback(async () => {
    try {
      const list = await api.get<TenantRecord[]>('/api/tenants');
      setTenants(list);
    } catch {
      // ignore transient error
    }
  }, []);

  const refreshCompanyAndSummary = useCallback(async () => {
    try {
      const [s, tList] = await Promise.all([
        api.get<CompanySettings>('/api/company-settings'),
        api.get<TenantRecord[]>('/api/tenants'),
      ]);
      setCompany(s);
      setTenants(tList);
      if (s?.default_language) {
        try {
          if (!localStorage.getItem('ss_etms_lang')) {
            void setI18nLanguage(s.default_language, false);
          }
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore initial transient error
    }
  }, [setI18nLanguage]);

  const refreshDashboard = useCallback(async () => {
    if (!currentUser) return;
    try {
      const [sumData, notifData] = await Promise.all([
        api.get<DashboardSummary>('/api/dashboard'),
        api.get<NotificationItem[]>('/api/notifications'),
      ]);
      setSummary(sumData);
      setNotifications(notifData);
    } catch {
      // ignore transient offline fetch failures
    }
  }, [currentUser]);

  const handleSwitchTenant = useCallback(
    async (nextTenantId: number) => {
      setApiTenant(nextTenantId);
      setActiveTenantId(nextTenantId);
      setTenantRefreshKey((k) => k + 1);
      await refreshCompanyAndSummary();
      if (currentUser) {
        await refreshDashboard();
      }
    },
    [currentUser, refreshCompanyAndSummary, refreshDashboard]
  );

  const refreshCompanyDeviceStatus = useCallback(async () => {
    try {
      const uid = getCompanyDeviceUid();
      const status = await api.get<CompanyDeviceSecurityStatus>(
        `/api/security/company-devices/status?device_uid=${encodeURIComponent(uid)}`
      );
      setCompanyDeviceStatus(status);
    } catch {
      // ignore transient connectivity errors
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const isDl = window.location.pathname === '/download';
      setPublicDownloadRoute(isDl);
      if (isDl) {
        setActiveModule('download');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const cleanupPrint = installGlobalBeforePrintFit();
    refreshCompanyAndSummary();
    refreshCompanyDeviceStatus();
    refreshQueueCount();
    void testConnection();

    // Protect private routes & restore active Supabase session (Google OAuth / confirmed email link)
    let cancelled = false;
    const syncSupabaseWorkspaceSession = async () => {
      try {
        const [sbUser, sbSession] = await Promise.all([getCurrentSupabaseUser(), getSupabaseSession()]);
        if (cancelled) return;
        if (sbUser && sbSession?.access_token && !currentUser) {
          const authRes = await api.post<AuthSessionResponse>('/api/auth/supabase', {
            access_token: sbSession.access_token,
            tenant_id: activeTenantId,
          });
          if (!cancelled && authRes?.user && authRes?.token) {
            setAuthMethod(authRes.auth_method || 'supabase');
            setAuthToken(authRes.token);
            setOfflineSyncKey(authRes.encrypted_sync_key || null);
            setEncryptedSyncKey(authRes.encrypted_sync_key || null);
            setApiActor(authRes.user.full_name, authRes.user.role);
            setCurrentUser(authRes.user);
            void refreshCompanyDeviceStatus();
          }
        } else if (!sbUser && currentUser && authMethod === 'supabase' && navigator.onLine) {
          setAuthToken(null);
          setOfflineSyncKey(null);
          setEncryptedSyncKey(null);
          setCurrentUser(null);
        }
      } catch (err) {
        if (!cancelled && !currentUser) {
          window.dispatchEvent(
            new CustomEvent('sevensunday:supabase-auth-error', {
              detail: err instanceof Error ? err.message : 'Supabase session verification failed.',
            })
          );
        }
      }
    };
    void syncSupabaseWorkspaceSession();

    const unsubSupabaseAuth = subscribeSupabaseAuth((event, session) => {
      if (event === 'SIGNED_OUT' && authMethod === 'supabase') {
        setAuthToken(null);
        setOfflineSyncKey(null);
        setEncryptedSyncKey(null);
        setCurrentUser(null);
        return;
      }
      if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session?.access_token && !currentUser) {
        void syncSupabaseWorkspaceSession();
      }
    });

    const unsubFirebaseAuth = subscribeFirebaseAuth((fbUser) => {
      if (fbUser && fbUser.emailVerified) {
        void ensureSignedInFirebaseUserDocument({
          companyId: String(activeTenantId || 1),
          fullName: currentUser?.full_name,
          department: currentUser?.department,
          role: currentUser?.role || 'Employee',
        }).then(() => {
          void flushCloudSyncQueue();
        });
      }
    });
    const handler = () => {
      refreshQueueCount();
    };
    const onSecurityChange = () => {
      void refreshCompanyDeviceStatus();
    };
    window.addEventListener('sevensunday-sync-queue-updated', handler);
    window.addEventListener('seven-sunday-sync-updated', handler);
    window.addEventListener('sevensunday:device-unverified', onSecurityChange);
    window.addEventListener('sevensunday:device-security-changed', onSecurityChange);
    return () => {
      cancelled = true;
      cleanupPrint();
      unsubSupabaseAuth();
      unsubFirebaseAuth();
      window.removeEventListener('sevensunday-sync-queue-updated', handler);
      window.removeEventListener('seven-sunday-sync-updated', handler);
      window.removeEventListener('sevensunday:device-unverified', onSecurityChange);
      window.removeEventListener('sevensunday:device-security-changed', onSecurityChange);
    };
  }, [refreshCompanyAndSummary, refreshCompanyDeviceStatus, refreshQueueCount, currentUser, authMethod, activeTenantId]);

  useEffect(() => {
    try {
      sessionStorage.removeItem(LEGACY_SESSION_KEY);
    } catch {
      // ignore
    }
    const onUnauthorized = () => {
      setAuthToken(null);
      setOfflineSyncKey(null);
      setEncryptedSyncKey(null);
      setCurrentUser(null);
    };
    window.addEventListener('sevensunday:unauthorized', onUnauthorized);
    return () => window.removeEventListener('sevensunday:unauthorized', onUnauthorized);
  }, []);

  useEffect(() => {
    const onDataImported = () => {
      refreshDashboard();
      setTenantRefreshKey((k) => k + 1);
    };
    window.addEventListener('sevensunday:data-imported', onDataImported);
    return () => window.removeEventListener('sevensunday:data-imported', onDataImported);
  }, [refreshDashboard]);

  useEffect(() => {
    if (currentUser) {
      refreshDashboard();
    }
  }, [currentUser, activeTenantId, refreshDashboard]);

  // Ctrl+K / Cmd+K Global Search Keyboard Shortcut
  useEffect(() => {
    if (!currentUser) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchModalOpen((open) => !open);
      } else if (e.key === 'Escape' && searchModalOpen) {
        setSearchModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentUser, searchModalOpen]);

  // Global database search across active tenant records
  useEffect(() => {
    const q = globalSearch.trim();
    if (!currentUser || q.length < 2) {
      setDbSearchResults([]);
      setSearchingDb(false);
      return;
    }
    let cancelled = false;
    setSearchingDb(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await api.get<GlobalSearchResult[]>(`/api/search?q=${encodeURIComponent(q)}`);
        if (!cancelled) {
          setDbSearchResults(res);
        }
      } catch {
        if (!cancelled) setDbSearchResults([]);
      } finally {
        if (!cancelled) setSearchingDb(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [globalSearch, currentUser, activeTenantId]);

  // Automatic background synchronization when network restores
  useEffect(() => {
    if (isOnline) {
      void flushCloudSyncQueue();
      if (pendingQueueCount > 0) {
        syncQueuedMutations(getApiActorHeaders()).then(() => {
          refreshQueueCount();
          refreshDashboard();
        });
      }
    }
  }, [isOnline, pendingQueueCount, refreshQueueCount, refreshDashboard]);

  const { connected: wsConnected, onlineUsers } = useRealtimeWS((evt) => {
    setLastWsEvent(evt);
    if (evt.event === 'company:device_security_updated') {
      void refreshCompanyDeviceStatus();
      return;
    }
    if (evt.event === 'tenant:updated') {
      refreshTenants();
      return;
    }
    if (evt.event !== 'presence:count') {
      refreshDashboard();
    }
  });

  const allowedModules = useMemo<ModuleKey[]>(() => {
    if (!currentUser) return [];
    return getAllowedModules(currentUser.role, company?.rbac_matrix, platformConfig);
  }, [currentUser, company?.rbac_matrix, platformConfig]);

  useEffect(() => {
    if (currentUser && !allowedModules.includes(activeModule)) {
      setActiveModule(allowedModules[0] || 'dashboard');
    }
  }, [currentUser, allowedModules, activeModule]);

  const handleLogin = (auth: AuthSessionResponse) => {
    if (!auth.user || !auth.token) return;
    const user = auth.user;
    setAuthMethod(auth.auth_method || 'password');
    setAuthToken(auth.token);
    setOfflineSyncKey(auth.encrypted_sync_key || null);
    setEncryptedSyncKey(auth.encrypted_sync_key || null);
    setApiActor(user.full_name, user.role);
    syncUserLanguagePreference(user.preferred_language);
    if (user.tenant_id && user.tenant_id !== activeTenantId) {
      setApiTenant(user.tenant_id);
      setActiveTenantId(user.tenant_id);
      refreshCompanyAndSummary();
    }
    setCurrentUser(user);
    setActiveModule('dashboard');
    void refreshCompanyDeviceStatus();
  };

  const handleSignOut = async () => {
    try {
      await api.post('/api/auth/logout');
    } catch {
      // ignore network error on sign-out
    }
    await Promise.all([signOutFirebase(), signOutSupabase()]);
    setAuthMethod('password');
    setAuthToken(null);
    setOfflineSyncKey(null);
    setEncryptedSyncKey(null);
    setCurrentUser(null);
  };

  const openPublicDownloadCenter = useCallback(() => {
    setPublicDownloadRoute(true);
    try {
      if (window.location.pathname !== '/download') {
        window.history.pushState({}, '', '/download');
      }
    } catch {
      // ignore history error
    }
  }, []);

  const openLoginFromDownload = useCallback(() => {
    setPublicDownloadRoute(false);
    try {
      if (window.location.pathname === '/download') {
        window.history.pushState({}, '', '/');
      }
    } catch {
      // ignore history error
    }
  }, []);

  const handleSelectModule = (key: ModuleKey) => {
    if (!allowedModules.includes(key)) return;
    setActiveModule(key);
    setSidebarOpen(false);
    setSearchModalOpen(false);
    setGlobalSearch('');
    setDbSearchResults([]);
    try {
      if (key === 'download' && window.location.pathname !== '/download') {
        window.history.pushState({}, '', '/download');
      } else if (key !== 'download' && window.location.pathname === '/download') {
        window.history.pushState({}, '', '/');
      }
    } catch {
      // ignore history error
    }
  };

  const deviceGateBlocked = Boolean(
    companyDeviceStatus?.policy_enabled && !companyDeviceStatus.device_verified
  );

  if (!currentUser) {
    if (publicDownloadRoute) {
      return (
        <div
          dir={i18nDir}
          className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 text-[#172033] dark:text-slate-100 flex flex-col"
        >
          <header className="h-16 bg-[#FFFFFF] dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-3 sticky top-0 z-20">
            <button
              type="button"
              onClick={openLoginFromDownload}
              className="flex items-center gap-2.5 text-left min-w-0"
            >
              <img
                src="/assets/aistudio/Seven_Sunday_Logo_2_desktop_addf2fa7.png"
                alt={company?.brand_name || 'Seven Sunday ETMS'}
                className="h-9 w-auto object-contain bg-white rounded-lg px-2 py-0.5 shrink-0"
              />
              <span className="hidden sm:inline font-display font-bold text-sm text-[#172033] dark:text-white truncate">
                {company?.brand_name || 'Seven Sunday ETMS'}
              </span>
            </button>

            <div className="flex items-center gap-2">
              {platformConfig.enable_multi_language !== false && <LanguageSwitcher compact />}
              <button
                type="button"
                onClick={() => setDarkMode((d) => !d)}
                title={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                className="p-2 text-[#172033] dark:text-slate-300 bg-[#F8FAFC] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-[#087CEB] rounded-lg"
              >
                {darkMode ? <Sun className="w-4 h-4 text-[#38BDF8]" /> : <Moon className="w-4 h-4" />}
              </button>
              <PWAInstallButton />
              <button
                type="button"
                onClick={openLoginFromDownload}
                className="px-3.5 py-2 text-xs font-bold text-white bg-[#087CEB] hover:bg-[#0265C4] rounded-lg whitespace-nowrap"
              >
                Sign In to Workspace
              </button>
            </div>
          </header>

          <main className="flex-1 max-w-[1320px] w-full mx-auto p-4 sm:p-6">
            <DownloadCenterModule
              standalonePublic
              onOpenWeb={openLoginFromDownload}
              companyName={company?.company_name}
            />
          </main>
        </div>
      );
    }

    return (
      <>
        <LoginScreen
          company={company}
          onLogin={handleLogin}
          tenants={tenants}
          activeTenantId={activeTenantId}
          onSelectTenant={handleSwitchTenant}
          lang={lang}
          onChangeLang={handleChangeLang}
          platformConfig={platformConfig}
          onOpenDownloadCenter={openPublicDownloadCenter}
        />
        {deviceGateBlocked && companyDeviceStatus && (
          <CompanyDeviceGateModal
            status={companyDeviceStatus}
            onVerified={refreshCompanyDeviceStatus}
            onRefreshStatus={refreshCompanyDeviceStatus}
          />
        )}
      </>
    );
  }

  const getModuleNavLabel = (key: ModuleKey, fallbackLabel: string) => {
    const custom = platformConfig.custom_module_labels?.[key];
    if (custom && custom.trim()) return custom.trim();
    const i18nKey = MODULE_I18N_KEYS[key];
    if (i18nKey) {
      const translated = t(i18nKey);
      if (translated && translated !== i18nKey) return translated;
    }
    return translateUi(lang, key, fallbackLabel, platformConfig.custom_module_labels);
  };

  const getModuleHeaderTitle = (key: ModuleKey) => {
    const customTitle = platformConfig.custom_module_titles?.[key];
    if (customTitle && customTitle.trim()) return customTitle.trim();
    if (i18nLang !== 'en') {
      const i18nKey = MODULE_I18N_KEYS[key];
      if (i18nKey) {
        const translated = t(i18nKey);
        if (translated && translated !== i18nKey) return translated;
      }
      return translateUi(lang, key, MODULE_TITLES[key]);
    }
    return MODULE_TITLES[key];
  };

  const visibleGroups = NAV_GROUPS.map((g) => {
    const grpKey = NAV_GROUP_I18N_KEYS[g.labelKey];
    const grpTranslated = grpKey ? t(grpKey) : '';
    return {
      ...g,
      displayLabel:
        grpTranslated && grpTranslated !== grpKey
          ? grpTranslated
          : translateUi(lang, g.labelKey, g.fallbackGroupLabel),
      items: g.items.filter((it) => allowedModules.includes(it.key)),
    };
  }).filter((g) => g.items.length > 0);

  const searchMatches = globalSearch.trim()
    ? visibleGroups
        .flatMap((g) => g.items)
        .filter((it) => {
          const label = getModuleNavLabel(it.key, it.fallbackLabel);
          const headerTitle = getModuleHeaderTitle(it.key);
          const q = globalSearch.toLowerCase();
          return label.toLowerCase().includes(q) || headerTitle.toLowerCase().includes(q);
        })
    : [];

  const formTemplateMatches =
    globalSearch.trim().length >= 1 && allowedModules.includes('company-forms')
      ? ALL_COMPANY_FORMS.filter((f) => {
          const q = globalSearch.trim().toLowerCase();
          return (
            f.code.toLowerCase().includes(q) ||
            f.name.toLowerCase().includes(q) ||
            f.departmentName.toLowerCase().includes(q)
          );
        }).slice(0, 8)
      : [];

  const filteredDbResults = dbSearchResults.filter((r) => allowedModules.includes(r.module));

  const isSupplyChain = SUPPLY_CHAIN_KEYS.includes(activeModule);
  const currency = company?.default_currency || 'ETB';
  const calendarMode = company?.calendar_mode || 'Gregorian';
  const logoSrc =
    company?.logo_data && company.logo_data.startsWith('data:')
      ? company.logo_data
      : '/assets/aistudio/Seven_Sunday_Logo_2_desktop_addf2fa7.png';
  const isRtl = i18nDir === 'rtl';
  const selectableTenants = tenants.filter(
    (t) => t.status === 'Active' || currentUser.role === 'System Administrator' || t.id === activeTenantId
  );
  const activeTenantObj =
    selectableTenants.find((t) => t.id === activeTenantId) ||
    tenants.find((t) => t.id === activeTenantId);
  const activeBranchSummary =
    company?.branches || activeTenantObj?.branches || 'Addis Ababa HQ';

  return (
    <div
      dir={i18nDir}
      className="app-root-shell min-h-screen flex bg-[#F8FAFC] dark:bg-slate-950 text-[#172033] dark:text-slate-100"
    >
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-[#18243A]/60 z-30 lg:hidden no-print"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Left/Start Sidebar (264px) */}
      <aside
        style={{ backgroundColor: platformConfig.secondary_color || '#18243A' }}
        className={`no-print fixed lg:sticky top-0 ${isRtl ? 'right-0 border-l' : 'left-0 border-r'} z-40 h-screen w-[264px] shrink-0 text-white border-slate-800 flex flex-col transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : isRtl ? 'translate-x-full lg:translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-16 px-4 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => handleSelectModule('dashboard')}
            className="flex items-center gap-2 text-left min-w-0"
          >
            <img
              src={logoSrc}
              alt={company?.brand_name || 'Seven Sunday Ethiopia'}
              className="h-9 w-auto max-w-[180px] object-contain bg-[#FFFFFF] rounded-lg px-2 py-1 shrink-0"
            />
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1.5 text-white/70 hover:text-white rounded-lg"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Relocated HQ & Branch Display Bar (Sidebar Workspace Selector) */}
        <div
          className="px-3 py-2.5 border-b border-white/10 bg-[#121C2E]/75 space-y-1.5 shrink-0"
          title={translateUi(lang, 'tenant_workspace', 'Branch & HQ Workspace')}
        >
          <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider text-[#7DD3FC]/90">
            <span className="flex items-center gap-1.5 truncate">
              <Building2 className="w-3 h-3 text-[#38BDF8] shrink-0" />
              {translateUi(lang, 'tenant_workspace', 'HQ & Branch Workspace')}
            </span>
            {activeTenantObj?.tenant_code && (
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-[#38BDF8] shrink-0">
                {activeTenantObj.tenant_code}
              </span>
            )}
          </div>

          {platformConfig.enable_multi_tenant !== false && selectableTenants.length > 0 ? (
            <select
              value={activeTenantId}
              onChange={(e) => handleSwitchTenant(Number(e.target.value))}
              aria-label="Branch and HQ workspace switcher"
              className="w-full px-2.5 py-1.5 text-xs font-semibold bg-white/10 hover:bg-white/15 text-white border border-white/15 rounded-lg focus:outline-none focus:border-[#38BDF8] transition-colors truncate"
            >
              {selectableTenants.map((t) => (
                <option key={t.id} value={t.id} className="bg-[#18243A] text-white">
                  {t.brand_name} ({t.tenant_code})
                </option>
              ))}
            </select>
          ) : (
            <div className="px-2.5 py-1.5 text-xs font-semibold bg-white/10 text-white border border-white/15 rounded-lg truncate">
              {company?.brand_name || 'Seven Sunday Ethiopia'}
            </div>
          )}

          <div
            className="flex items-center gap-1.5 text-[11px] text-white/75 truncate"
            title={activeBranchSummary}
          >
            <GitBranch className="w-3 h-3 text-[#38BDF8] shrink-0" />
            <span className="truncate">{activeBranchSummary}</span>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {visibleGroups.map((group) => (
            <div key={group.labelKey}>
              <div className="px-3 mb-1.5 text-[10px] font-bold uppercase tracking-wider text-[#7DD3FC]/90">
                {group.displayLabel}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const active = activeModule === item.key;
                  const label = getModuleNavLabel(item.key, item.fallbackLabel);
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => handleSelectModule(item.key)}
                      style={active ? { backgroundColor: platformConfig.primary_color || '#087CEB' } : undefined}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs rounded-lg transition-colors text-start whitespace-nowrap ${
                        active
                          ? 'text-white font-bold shadow-sm'
                          : 'text-white/85 font-medium hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <span className={active ? 'text-white' : 'text-[#38BDF8]'}>
                        {item.icon}
                      </span>
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-white/10 bg-[#121C2E] flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/assets/aistudio/Seven_Sunday_app_icon_e967a609.png"
              alt="Seven Sunday EMS"
              className="w-8 h-8 rounded-lg border border-[#087CEB]/35 bg-[#FFFFFF] object-contain p-0.5 shrink-0"
            />
            <div className="min-w-0">
              <div className="font-semibold text-white truncate">{currentUser.full_name}</div>
              <div className="text-[11px] text-[#38BDF8] font-medium truncate">{currentUser.role}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            title={translateUi(lang, 'sign_out', 'Sign Out')}
            className="p-1.5 text-white/70 hover:text-red-300 rounded-lg hover:bg-white/10 shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="app-content-shell flex-1 min-w-0 overflow-x-clip flex flex-col">
        <OfflineIndicator pendingCount={pendingQueueCount} />

        <header className="no-print h-16 bg-[#FFFFFF] dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3 sm:px-6 flex items-center justify-between gap-3 sticky top-0 z-20">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 text-[#172033] dark:text-slate-300 hover:bg-[#F8FAFC] rounded-lg border border-slate-200 dark:border-slate-700 shrink-0"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-[#18243A] dark:text-[#38BDF8] font-semibold whitespace-nowrap hidden xl:inline">
                {company?.brand_name || 'Seven Sunday Ethiopia'}
              </span>
              <span className="text-slate-300 dark:text-slate-700 hidden xl:inline">/</span>
              <h1 className="font-display font-bold text-[#172033] dark:text-white truncate">
                {getModuleHeaderTitle(activeModule)}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Adjusted Global Search (Ctrl+K) Bar */}
            <button
              type="button"
              onClick={() => setSearchModalOpen(true)}
              className="inline-flex items-center justify-between gap-2 w-auto sm:w-52 md:w-64 lg:w-72 px-2.5 sm:px-3 py-1.5 text-xs text-slate-500 dark:text-slate-300 bg-[#F8FAFC] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-[#087CEB] rounded-lg transition-colors min-w-0 shrink-0"
              title="Open Global Search (Ctrl+K)"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <Search className="w-3.5 h-3.5 text-[#087CEB] shrink-0" />
                <span className="hidden sm:inline font-medium truncate">
                  {translateUi(lang, 'search_placeholder', 'Search modules, forms, records...')}
                </span>
                <span className="sm:hidden font-medium">{translateUi(lang, 'search_short', 'Search')}</span>
              </span>
              <kbd className="hidden lg:inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono font-bold text-[#18243A] dark:text-[#38BDF8] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded shrink-0">
                Ctrl+K
              </kbd>
            </button>

            {/* Multi-Language Switcher (200+ World Languages + RTL) */}
            {platformConfig.enable_multi_language !== false && <LanguageSwitcher />}

            {/* Dark / Light Theme Toggle */}
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              title={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="p-2 text-[#172033] dark:text-slate-300 bg-[#F8FAFC] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-[#087CEB] rounded-lg transition-colors"
            >
              {darkMode ? <Sun className="w-4 h-4 text-[#38BDF8]" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Notifications Bell */}
            {allowedModules.includes('approvals') && (
              <button
                type="button"
                onClick={() => handleSelectModule('approvals')}
                title="Approvals & Notifications"
                className="relative p-2 text-[#172033] dark:text-slate-300 bg-[#F8FAFC] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-[#087CEB] rounded-lg transition-colors"
              >
                <Bell className="w-4 h-4" />
                {notifications.length > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#087CEB] text-white text-[10px] font-bold flex items-center justify-center">
                    {notifications.length}
                  </span>
                )}
              </button>
            )}

            <PWAInstallButton
              onOpenDownloadCenter={() => handleSelectModule('download')}
            />

            {allowedModules.includes('chat') && (
              <button
                type="button"
                onClick={() => handleSelectModule('chat')}
                style={{ backgroundColor: platformConfig.primary_color || '#087CEB' }}
                className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-bold text-white hover:opacity-90 rounded-lg transition-opacity whitespace-nowrap shrink-0"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {translateUi(lang, 'corporate_chat', 'Corporate Chat')}
                </span>
              </button>
            )}
          </div>
        </header>

        {/* Keyed by activeTenantId + tenantRefreshKey so switching tenant cleanly reloads all module data */}
        <main key={`${activeTenantId}-${tenantRefreshKey}`} className="app-main-shell relative z-0 flex-1 min-w-0 p-3 sm:p-6 max-w-[1440px] w-full mx-auto">
          {platformConfig.enable_multi_language !== false && (
            <WorkspaceTranslationBar activeModule={activeModule} />
          )}
          {activeModule === 'dashboard' && (
            <DashboardModule
              summary={summary}
              company={company}
              onNavigate={handleSelectModule}
              allowedModules={allowedModules}
            />
          )}
          {activeModule === 'admin' && (
            <AdminModule
              settings={company}
              onSettingsUpdated={(updated) => {
                setCompany(updated);
                if (updated.default_language) {
                  handleChangeLang(updated.default_language);
                }
                refreshTenants();
              }}
              onRefreshDashboard={refreshDashboard}
              currentUserRole={currentUser.role}
              tenants={tenants}
              activeTenantId={activeTenantId}
              onSwitchTenant={handleSwitchTenant}
              onTenantsChanged={refreshTenants}
            />
          )}
          {activeModule === 'hr' && (
            <HrPayrollModule
              mode="hr"
              currency={currency}
              company={company}
              currentUserName={currentUser.full_name}
              currentUserRole={currentUser.role}
              onRefreshDashboard={refreshDashboard}
            />
          )}
          {activeModule === 'salary' && (
            <SalaryModule
              currency={currency}
              company={company}
              currentUserRole={currentUser.role}
              onRefreshDashboard={refreshDashboard}
            />
          )}
          {activeModule === 'payroll' && (
            <HrPayrollModule
              mode="payroll"
              currency={currency}
              company={company}
              currentUserName={currentUser.full_name}
              currentUserRole={currentUser.role}
              onRefreshDashboard={refreshDashboard}
            />
          )}
          {activeModule === 'devices' && (
            <DevicesModule
              lastWsEvent={lastWsEvent}
              onNavigate={handleSelectModule}
              onRefreshDashboard={refreshDashboard}
            />
          )}
          {activeModule === 'attendance' && (
            <AttendanceModule
              currency={currency}
              calendarMode={calendarMode}
              currentUserRole={currentUser.role}
              lastWsEvent={lastWsEvent}
              onRefreshDashboard={refreshDashboard}
            />
          )}
          {activeModule === 'scheduling' && (
            <SchedulingModule
              company={company}
              calendarMode={calendarMode}
              currentUserRole={currentUser.role}
              currentUserCode={currentUser.email}
              onRefreshDashboard={refreshDashboard}
            />
          )}
          {activeModule === 'leave' && <LeaveModule onRefreshDashboard={refreshDashboard} />}
          {activeModule === 'secretary' && (
            <SecretaryModule company={company} onRefreshDashboard={refreshDashboard} />
          )}
          {activeModule === 'company-forms' && (
            <CompanyFormsModule company={company} onRefreshDashboard={refreshDashboard} />
          )}
          {activeModule === 'gate-pass' && (
            <GatePassModule company={company} onRefreshDashboard={refreshDashboard} />
          )}
          {isSupplyChain && (
            <SupplyChainModule
              activeTab={supplySubTab}
              onTabChange={(tab) => {
                if (SUPPLY_CHAIN_KEYS.includes(tab as ModuleKey)) {
                  handleSelectModule(tab as ModuleKey);
                } else {
                  setSupplySubTab(tab);
                }
              }}
              onRefreshDashboard={refreshDashboard}
            />
          )}
          {activeModule === 'sales-crm' && <SalesCrmModule onRefreshDashboard={refreshDashboard} />}
          {activeModule === 'finance' && (
            <FinanceModule
              company={company}
              currency={currency}
              onRefreshDashboard={refreshDashboard}
            />
          )}
          {activeModule === 'assets' && (
            <AssetsVehiclesModule mode="assets" currency={currency} onRefreshDashboard={refreshDashboard} />
          )}
          {activeModule === 'vehicles' && (
            <AssetsVehiclesModule mode="vehicles" currency={currency} onRefreshDashboard={refreshDashboard} />
          )}
          {activeModule === 'reports' && (
            <ReportsModule company={company} currency={currency} />
          )}
          {activeModule === 'chat' && (
            <ChatModule
              currentUser={currentUser}
              wsConnected={wsConnected}
              onlineUsers={onlineUsers}
              lastWsEvent={lastWsEvent}
              onRefreshDashboard={refreshDashboard}
            />
          )}
          {(activeModule === 'approvals' || activeModule === 'audit' || activeModule === 'sync') && (
            <OperationsCenterModule
              mode={activeModule}
              isOnline={isOnline}
              onNavigate={handleSelectModule}
              currentUser={currentUser}
              encryptedSyncKey={encryptedSyncKey}
            />
          )}
          {activeModule === 'download' && (
            <DownloadCenterModule
              onOpenWeb={() => handleSelectModule('dashboard')}
              companyName={company?.company_name}
            />
          )}
        </main>
      </div>

      {/* Global Ctrl+K Search Command Display Modal */}
      {searchModalOpen && (
        <div
          className="no-print fixed inset-0 z-50 bg-[#18243A]/65 flex items-start justify-center p-4 pt-12 sm:pt-20"
          onClick={() => setSearchModalOpen(false)}
        >
          <div
            className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3">
              <Search className="w-4 h-4 text-[#087CEB] shrink-0" />
              <input
                type="text"
                autoFocus
                placeholder={translateUi(lang, 'search_placeholder', `Search modules, ${ALL_COMPANY_FORMS.length} company forms, staff, schedules, gate passes, SKUs...`)}
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                className="flex-1 text-sm bg-transparent text-[#172033] dark:text-white focus:outline-none"
              />
              {globalSearch && (
                <button
                  type="button"
                  onClick={() => {
                    setGlobalSearch('');
                    setDbSearchResults([]);
                  }}
                  className="text-xs font-semibold text-slate-400 hover:text-[#172033] dark:hover:text-white"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => setSearchModalOpen(false)}
                className="px-2 py-1 text-[11px] font-mono text-slate-500 bg-slate-100 dark:bg-slate-800 rounded"
              >
                ESC
              </button>
            </div>

            <div className="max-h-[68vh] overflow-y-auto p-3 space-y-4">
              {globalSearch.trim().length === 0 ? (
                <div>
                  <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Quick Navigation Shortcuts · Tenant #{activeTenantId} ({company?.brand_name || 'Workspace'})
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-1">
                    {(
                      [
                        ['dashboard', 'Operations & Financial Dashboard'],
                        ['scheduling', '3-Shift & 4-Shift Scheduling & Dept Timetables'],
                        ['attendance', 'Morning / Afternoon / Night Attendance & OT'],
                        ['company-forms', `Company Forms (${ALL_COMPANY_FORMS.length} Templates) & Attendance Sheets`],
                        ['payroll', 'Payroll Sheet, Absence & Overtime'],
                        ['admin', 'System Administrator & Multi-Tenancy'],
                      ] as Array<[ModuleKey, string]>
                    )
                      .filter(([k]) => allowedModules.includes(k))
                      .map(([k, desc]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => handleSelectModule(k)}
                          className="text-left p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-[#087CEB] hover:bg-[#EAF4FF]/60 dark:hover:bg-slate-800 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-[#172033] dark:text-white truncate">
                              {getModuleHeaderTitle(k)}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{desc}</div>
                          </div>
                          <span className="text-[10px] font-mono text-[#087CEB] shrink-0">Open</span>
                        </button>
                      ))}
                  </div>
                </div>
              ) : (
                <>
                  {searchMatches.length > 0 && (
                    <div>
                      <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Modules ({searchMatches.length})
                      </div>
                      <div className="space-y-1">
                        {searchMatches.slice(0, 6).map((m) => (
                          <button
                            key={m.key}
                            type="button"
                            onClick={() => handleSelectModule(m.key)}
                            className="w-full px-3 py-2 text-left text-xs text-[#172033] dark:text-slate-200 hover:bg-[#EAF4FF] dark:hover:bg-slate-800 rounded-lg flex items-center justify-between gap-2"
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <span className="text-[#087CEB]">{m.icon}</span>
                              <span className="truncate font-semibold">{getModuleHeaderTitle(m.key)}</span>
                            </span>
                            <span className="text-[10px] font-mono text-slate-400 shrink-0">Module</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {formTemplateMatches.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Company Form Templates ({formTemplateMatches.length} shown)
                      </div>
                      <div className="space-y-1">
                        {formTemplateMatches.map((f) => (
                          <button
                            key={f.code}
                            type="button"
                            onClick={() => {
                              handleSelectModule('company-forms');
                              window.setTimeout(() => {
                                window.dispatchEvent(new CustomEvent('sevensunday:open-form', { detail: f.code }));
                              }, 30);
                            }}
                            className="w-full px-3 py-2 text-left hover:bg-[#EAF4FF] dark:hover:bg-slate-800 rounded-lg flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[#172033] dark:text-white truncate">
                                {f.name}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {f.code} · {f.departmentName}
                              </div>
                            </div>
                            <span className="shrink-0 text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-[#EAF4FF] text-[#18243A]">
                              Form
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center justify-between">
                      <span>Live SQLite Database Records (Tenant #{activeTenantId})</span>
                      {searchingDb && <span className="text-[#087CEB]">Searching...</span>}
                    </div>
                    {filteredDbResults.length === 0 ? (
                      <div className="px-3 py-2 text-xs text-slate-500">
                        {globalSearch.trim().length < 2
                          ? 'Type at least 2 characters to query staff, gate passes, SKUs, approvals, documents...'
                          : searchingDb
                          ? 'Querying database...'
                          : 'No matching database records found.'}
                      </div>
                    ) : (
                      <div className="space-y-1">
                        {filteredDbResults.slice(0, 12).map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleSelectModule(item.module)}
                            className="w-full px-3 py-2 text-left hover:bg-[#EAF4FF] dark:hover:bg-slate-800 rounded-lg flex items-start justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[#172033] dark:text-white truncate">
                                {item.title}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {item.subtitle}
                              </div>
                            </div>
                            <span className="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded bg-[#18243A] text-[#38BDF8]">
                              {item.category}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {deviceGateBlocked && companyDeviceStatus && (
        <CompanyDeviceGateModal
          status={companyDeviceStatus}
          onVerified={refreshCompanyDeviceStatus}
          onRefreshStatus={refreshCompanyDeviceStatus}
        />
      )}
    </div>
  );
}
