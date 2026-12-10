import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import i18n from './i18n';
import {
  Activity,
  BarChart3,
  BookOpen,
  Calendar,
  FileCheck2,
  FileText,
  Landmark,
  LayoutDashboard,
  Loader2,
  Mail,
  MessageSquare,
  Receipt,
  Users,
} from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { PasswordRecoveryCard } from './components/PasswordRecoveryCard';
import { AdminAppointmentsView } from './components/admin/AdminAppointmentsView';
import { AdminAuditView } from './components/admin/AdminAuditView';
import { AdminClientsView } from './components/admin/AdminClientsView';
import { AdminDashboard } from './components/admin/AdminDashboard';
import { AdminInquiriesView } from './components/admin/AdminInquiriesView';
import { AdminReviewsView } from './components/admin/AdminReviewsView';
import { Header } from './components/layout/Header';
import { TopBarProvider } from './components/layout/TopBarContext';
import { Sidebar, type NavItem } from './components/layout/Sidebar';
import { PennyMascot } from './components/shared/PennyMascot';
import { getAvailableTaxYears, resolveSupportedTaxYear } from './components/shared/TaxYearSelector';
import { BrandMark, ToastContainer } from './components/shared/UiPrimitives';
import { Assistant } from './pages/Assistant';
import { Dashboard } from './pages/Dashboard';
import { Documents } from './pages/Documents';
import { Learn } from './pages/Learn';
import { Reports } from './pages/Reports';
import { Settings } from './pages/Settings';
import { SuperadminClients } from './pages/SuperadminClients';
import { TaxCenter } from './pages/TaxCenter';
import { TaxTeam, type TaxTeamTab } from './pages/TaxTeam';
import { Transactions } from './pages/Transactions';
import {
  DEMO_ADMIN_ID,
  DEMO_APPOINTMENTS,
  DEMO_ASSIGNMENTS,
  DEMO_AUDIT_LOGS,
  DEMO_CHAT_MESSAGES,
  DEMO_CLIENT_INQUIRIES,
  DEMO_CLIENT_PRIMARY_ID,
  DEMO_DOCUMENTS,
  DEMO_EXTRACTIONS,
  DEMO_NOTIFICATIONS,
  DEMO_PROFILES,
  DEMO_TRANSACTIONS,
} from './data/demoData';
import {
  initialRecoveryHashState,
  isSupabaseConfigured,
  parseRecoveryHash,
  supabase,
} from './lib/supabase';
import {
  answerLiveClientInquiry,
  assignClientRpc,
  fetchLiveSuperadminDirectory,
  invokeDocumentExtraction,
  ExtractionTimeoutError,
  invokeInquiryNotificationEmail,
  invokeNotificationEmail,
  invokeTaxAssistant,
  loadLiveWorkspaceData,
  setLiveClientInquiryEmailStatus,
  setUserRoleRpc,
  verifyLiveBankStatementTransactions,
} from './services/dataService';
import type {
  AppMode,
  Appointment,
  AppointmentStatus,
  AssignmentHistoryRecord,
  AuditLog,
  BankStatementImportRecord,
  ChatMessage,
  ClientAssignment,
  ClientInquiry,
  DocumentExtraction,
  DocumentType,
  ExtractedLineItem,
  FinancialDocument,
  InvoicePaymentStatus,
  PortalNotification,
  TaxBreakdownItem,
  ToastItem,
  Transaction,
  TransactionType,
  UserProfile,
} from './types';
import {
  calculateDashboardSummary,
  formatDisplayName,
  formatShortDate,
  verifyPennyMatchesDashboardTotals,
} from './utils/finance';
import {
  normalizeInvoicePaymentStatus,
  normalizeLineItems,
  normalizeTaxBreakdown,
  parseOptionalNonNegativeNumber,
} from './utils/itemizedExtraction';

export default function App() {
  const { t } = useTranslation();
  // Theme state synced cleanly with Tailwind v4 `@custom-variant dark`
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      localStorage.getItem('pennywise-pro-theme') === 'dark' ||
      localStorage.getItem('mapleledger-theme') === 'dark'
    );
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem('pennywise-pro-theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  const [recoveryMode, setRecoveryMode] = useState<boolean>(() => {
    if (initialRecoveryHashState.hasError) return false;
    if (initialRecoveryHashState.isRecovery) return true;
    return typeof window !== 'undefined' && parseRecoveryHash(window.location.hash).isRecovery;
  });
  const [recoveryLinkExpired, setRecoveryLinkExpired] = useState<boolean>(() => {
    if (initialRecoveryHashState.hasError) return true;
    return typeof window !== 'undefined' && parseRecoveryHash(window.location.hash).hasError;
  });
  const recoveryModeRef = useRef<boolean>(recoveryMode);
  const recoveryLinkExpiredRef = useRef<boolean>(recoveryLinkExpired);

  const [authLoading, setAuthLoading] = useState<boolean>(
    isSupabaseConfigured && !initialRecoveryHashState.isRecovery && !initialRecoveryHashState.hasError,
  );
  const [mode, setMode] = useState<AppMode | null>(null);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [activeNav, setActiveNav] = useState<string>('dashboard');
  const [selectedAdminClientId, setSelectedAdminClientId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem('pennywise-pro-sidebar-collapsed') === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('pennywise-pro-sidebar-collapsed', String(sidebarCollapsed));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }, [sidebarCollapsed]);

  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [txInitialFilters, setTxInitialFilters] = useState<{
    category?: string;
    type?: 'all' | TransactionType;
    taxYear?: string;
    period?: string;
    customStart?: string;
    customEnd?: string;
    nonce: number;
  } | null>(null);
  const [reportInitialFilters, setReportInitialFilters] = useState<{
    taxYear?: string;
    period?: string;
    customStart?: string;
    customEnd?: string;
    nonce: number;
  } | null>(null);
  const [selectedTaxYear, setSelectedTaxYear] = useState<number>(2026);
  const [dashboardPeriod, setDashboardPeriod] = useState<string>('full');
  const [dashboardCustomStart, setDashboardCustomStart] = useState<string>('2026-01-01');
  const [dashboardCustomEnd, setDashboardCustomEnd] = useState<string>('2026-12-31');

  useEffect(() => {
    setDashboardCustomStart(`${selectedTaxYear}-01-01`);
    setDashboardCustomEnd(`${selectedTaxYear}-12-31`);
    setDashboardPeriod((prev) => (prev === 'custom' ? 'full' : prev));
  }, [selectedTaxYear]);
  const [adminNavFilters, setAdminNavFilters] = useState<{
    reviewStatus?: 'pending' | 'all' | 'confirmed';
    documentId?: string | null;
    appointmentStatus?: 'all' | AppointmentStatus;
    inquiryStatus?: 'all' | 'open' | 'answered' | 'closed';
    inquiryId?: string | null;
    txStatus?: 'all' | 'recorded' | 'verified';
    nonce: number;
  } | null>(null);
  const [assistantInitialPrompt, setAssistantInitialPrompt] = useState<string | null>(null);
  const [assistantPrefillPrompt, setAssistantPrefillPrompt] = useState<string | null>(null);
  const [taxTeamTabState, setTaxTeamTabState] = useState<{
    tab: TaxTeamTab;
    nonce: number;
  }>({ tab: 'messages', nonce: 0 });
  const [dataLoading, setDataLoading] = useState(false);

  // Domain State
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [assignments, setAssignments] = useState<ClientAssignment[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [documents, setDocuments] = useState<FinancialDocument[]>([]);
  const [extractions, setExtractions] = useState<DocumentExtraction[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [notifications, setNotifications] = useState<PortalNotification[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [statementImports, setStatementImports] = useState<BankStatementImportRecord[]>([]);
  const [bankStatementImportReady, setBankStatementImportReady] = useState<boolean>(false);
  const [clientInquiries, setClientInquiries] = useState<ClientInquiry[]>([]);
  const [assignmentHistory, setAssignmentHistory] = useState<AssignmentHistoryRecord[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback(
    (type: ToastItem['type'], title: string, description?: string) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, type, title, description }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 5200);
    },
    [],
  );

  // Load live Supabase session & workspace
  const hydrateLiveSession = useCallback(
    async (userId: string) => {
      if (!supabase) return;
      if (recoveryModeRef.current || recoveryLinkExpiredRef.current) {
        setAuthLoading(false);
        return;
      }
      setDataLoading(true);
      try {
        const { data: profileData, error: profileErr } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', userId)
          .single();

        if (profileErr || !profileData) {
          throw new Error(
            profileErr?.message ||
              'Profile record missing. Ensure the Supabase initial SQL migration has been applied.',
          );
        }

        const profile = profileData as UserProfile;
        const workspace = await loadLiveWorkspaceData(profile);

        if (recoveryModeRef.current || recoveryLinkExpiredRef.current) {
          return;
        }

        setMode('live');
        setCurrentUser(profile);
        setProfiles(workspace.profiles);
        setAssignments(workspace.assignments);
        setTransactions(workspace.transactions);
        setDocuments(workspace.documents);
        setExtractions(workspace.extractions);
        setAppointments(workspace.appointments);
        setNotifications(workspace.notifications);
        setChatMessages(workspace.chatMessages);
        setAuditLogs(workspace.auditLogs);
        setStatementImports(workspace.statementImports);
        setBankStatementImportReady(workspace.bankStatementImportReady);
        setClientInquiries(workspace.clientInquiries);
        setAssignmentHistory(workspace.assignmentHistory);
        setSelectedTaxYear(resolveSupportedTaxYear(profile.preferred_tax_year));
        setActiveNav(
          profile.role === 'superadmin'
            ? 'superadmin-clients'
            : profile.role === 'admin'
              ? 'admin-dashboard'
              : 'dashboard',
        );
      } catch (err) {
        pushToast(
          'error',
          t('toasts.supabaseLoadFailed'),
          err instanceof Error ? err.message : t('toasts.supabaseLoadFailedDesc'),
        );
      } finally {
        setDataLoading(false);
        setAuthLoading(false);
      }
    },
    [pushToast],
  );

  useEffect(() => {
    const syncRecoveryFromHash = () => {
      if (typeof window === 'undefined') return;
      const { isRecovery, hasError } = parseRecoveryHash(window.location.hash);
      if (hasError) {
        recoveryLinkExpiredRef.current = true;
        recoveryModeRef.current = false;
        setRecoveryLinkExpired(true);
        setRecoveryMode(false);
        setAuthLoading(false);
      } else if (isRecovery) {
        recoveryModeRef.current = true;
        recoveryLinkExpiredRef.current = false;
        setRecoveryMode(true);
        setRecoveryLinkExpired(false);
        setAuthLoading(false);
      }
    };

    syncRecoveryFromHash();
    window.addEventListener('hashchange', syncRecoveryFromHash);

    if (!isSupabaseConfigured || !supabase) {
      setAuthLoading(false);
      return () => {
        window.removeEventListener('hashchange', syncRecoveryFromHash);
      };
    }

    // Register onAuthStateChange first at app startup before any role-based routing runs
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        recoveryModeRef.current = true;
        recoveryLinkExpiredRef.current = false;
        setRecoveryMode(true);
        setRecoveryLinkExpired(false);
        setAuthLoading(false);
        return;
      }

      if (recoveryModeRef.current || recoveryLinkExpiredRef.current) {
        setAuthLoading(false);
        return;
      }

      if (event === 'INITIAL_SESSION') {
        if (session?.user) {
          hydrateLiveSession(session.user.id);
        } else {
          setAuthLoading(false);
        }
      } else if (event === 'SIGNED_IN' && session?.user) {
        hydrateLiveSession(session.user.id);
      } else if (event === 'SIGNED_OUT') {
        setMode(null);
        setCurrentUser(null);
        setAuthLoading(false);
      }
    });

    return () => {
      window.removeEventListener('hashchange', syncRecoveryFromHash);
      listener.subscription.unsubscribe();
    };
  }, [hydrateLiveSession]);

  const handlePasswordRecoveryComplete = useCallback(
    async (updatedUserId?: string) => {
      if (typeof window !== 'undefined' && (window.location.hash || window.location.href.includes('#'))) {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
      }

      recoveryModeRef.current = false;
      recoveryLinkExpiredRef.current = false;

      let userId = updatedUserId;
      if (!userId && supabase) {
        const { data } = await supabase.auth.getSession();
        userId = data.session?.user?.id;
      }

      if (userId) {
        await hydrateLiveSession(userId);
      }

      setRecoveryMode(false);
      setRecoveryLinkExpired(false);

      pushToast('success', t('toasts.passwordUpdated'));
    },
    [hydrateLiveSession, pushToast, t],
  );

  const handleBackToLoginFromExpiredLink = useCallback(async () => {
    if (typeof window !== 'undefined' && (window.location.hash || window.location.href.includes('#'))) {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    }

    recoveryLinkExpiredRef.current = false;
    recoveryModeRef.current = false;
    setRecoveryLinkExpired(false);
    setRecoveryMode(false);
    setMode(null);
    setCurrentUser(null);
    setAuthLoading(false);

    if (supabase) {
      await supabase.auth.signOut().catch(() => {});
    }
  }, []);

  // Enter clearly separated Demo Mode
  const handleEnterDemo = (role: 'client' | 'admin') => {
    const demoUser =
      role === 'admin'
        ? DEMO_PROFILES.find((p) => p.id === DEMO_ADMIN_ID)!
        : DEMO_PROFILES.find((p) => p.id === DEMO_CLIENT_PRIMARY_ID)!;

    setMode('demo');
    setCurrentUser(demoUser);
    setProfiles(DEMO_PROFILES);
    setAssignments(DEMO_ASSIGNMENTS);
    setTransactions(DEMO_TRANSACTIONS);
    setDocuments(DEMO_DOCUMENTS);
    setExtractions(DEMO_EXTRACTIONS);
    setAppointments(DEMO_APPOINTMENTS);
    setNotifications(DEMO_NOTIFICATIONS);
    setChatMessages(DEMO_CHAT_MESSAGES);
    setAuditLogs(DEMO_AUDIT_LOGS);
    setStatementImports([]);
    setBankStatementImportReady(false);
    setClientInquiries(DEMO_CLIENT_INQUIRIES);
    setAssignmentHistory([]);
    setSelectedTaxYear(resolveSupportedTaxYear(demoUser.preferred_tax_year));
    setActiveNav(role === 'admin' ? 'admin-dashboard' : 'dashboard');
    setSelectedAdminClientId(DEMO_CLIENT_PRIMARY_ID);
    pushToast(
      'info',
      t('toasts.demoModeEntered', {
        role: role === 'admin' ? t('toasts.roles.admin') : t('toasts.roles.client'),
      }),
      t('toasts.demoModeEnteredDesc'),
    );
  };

  const handleSwitchDemoRole = () => {
    if (mode !== 'demo' || !currentUser) return;
    const nextRole = currentUser.role === 'admin' ? 'client' : 'admin';
    const nextUser =
      nextRole === 'admin'
        ? profiles.find((p) => p.id === DEMO_ADMIN_ID) ?? DEMO_PROFILES[3]
        : profiles.find((p) => p.id === DEMO_CLIENT_PRIMARY_ID) ?? DEMO_PROFILES[0];
    setCurrentUser(nextUser);
    setSelectedTaxYear(resolveSupportedTaxYear(nextUser.preferred_tax_year));
    setActiveNav(nextRole === 'admin' ? 'admin-dashboard' : 'dashboard');
    pushToast(
      'info',
      t('toasts.demoSwitched', {
        portal: nextRole === 'admin' ? t('toasts.portals.admin') : t('toasts.portals.client'),
      }),
    );
  };

  const handleLogout = async () => {
    if (mode === 'live' && supabase) {
      await supabase.auth.signOut();
    }
    setMode(null);
    setCurrentUser(null);
    setMobileMenuOpen(false);
    pushToast('success', t('toasts.signedOutSuccess'));
  };

  // Scoped derivations enforcing Client vs. Assigned Administrator isolation
  const assignedAdmin = useMemo(() => {
    if (!currentUser || currentUser.role !== 'client') return null;
    const adminId =
      currentUser.assigned_admin_id !== undefined
        ? currentUser.assigned_admin_id
        : (assignments.find((a) => a.client_id === currentUser.id && a.active)?.admin_id ?? null);
    if (!adminId) return null;
    return profiles.find((p) => p.id === adminId) ?? null;
  }, [currentUser, assignments, profiles]);

  const assignedClients = useMemo(() => {
    if (!currentUser || currentUser.role !== 'admin') return [];
    const allowedIds = new Set(
      assignments.filter((a) => a.admin_id === currentUser.id && a.active).map((a) => a.client_id),
    );
    return profiles.filter((p) => {
      if (p.role !== 'client') return false;
      if (p.assigned_admin_id !== undefined) {
        return p.assigned_admin_id === currentUser.id;
      }
      return allowedIds.has(p.id);
    });
  }, [currentUser, assignments, profiles]);

  const assignedClientIds = useMemo(
    () => new Set(assignedClients.map((c) => c.id)),
    [assignedClients],
  );

  const scopedTransactions = useMemo(() => {
    if (!currentUser) return [];
    if (currentUser.role === 'client') {
      return transactions.filter((t) => t.client_id === currentUser.id);
    }
    return transactions.filter((t) => assignedClientIds.has(t.client_id));
  }, [currentUser, transactions, assignedClientIds]);

  const scopedDocuments = useMemo(() => {
    if (!currentUser) return [];
    if (currentUser.role === 'client') {
      return documents.filter((d) => d.client_id === currentUser.id);
    }
    return documents.filter((d) => assignedClientIds.has(d.client_id));
  }, [currentUser, documents, assignedClientIds]);

  const scopedExtractions = useMemo(() => {
    if (!currentUser) return [];
    if (currentUser.role === 'client') {
      return extractions.filter((e) => e.client_id === currentUser.id);
    }
    return extractions.filter((e) => assignedClientIds.has(e.client_id));
  }, [currentUser, extractions, assignedClientIds]);

  const scopedAppointments = useMemo(() => {
    if (!currentUser) return [];
    if (currentUser.role === 'client') {
      return appointments.filter((a) => a.client_id === currentUser.id);
    }
    return appointments.filter((a) => a.admin_id === currentUser.id && assignedClientIds.has(a.client_id));
  }, [currentUser, appointments, assignedClientIds]);

  const scopedNotifications = useMemo(() => {
    if (!currentUser) return [];
    return notifications.filter((n) => n.recipient_id === currentUser.id);
  }, [currentUser, notifications]);

  const scopedChatMessages = useMemo(() => {
    if (!currentUser) return [];
    return chatMessages.filter((m) => m.user_id === currentUser.id);
  }, [currentUser, chatMessages]);

  const scopedClientInquiries = useMemo(() => {
    if (!currentUser) return [];
    if (currentUser.role === 'client') {
      return clientInquiries.filter((i) => i.client_id === currentUser.id);
    }
    return clientInquiries.filter((i) => assignedClientIds.has(i.client_id));
  }, [currentUser, clientInquiries, assignedClientIds]);

  const openInquiryCount = useMemo(
    () => scopedClientInquiries.filter((i) => i.status === 'open').length,
    [scopedClientInquiries],
  );

  const unreadNotifCount = useMemo(
    () => scopedNotifications.filter((n) => !n.is_read).length,
    [scopedNotifications],
  );

  const appendAudit = useCallback(
    async (action: string, entityType: string, targetClientId: string | null, metadata: Record<string, unknown>, entityId?: string) => {
      if (!currentUser) return;
      const newLog: AuditLog = {
        id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        actor_id: currentUser.id,
        actor_name: currentUser.full_name || currentUser.email,
        target_client_id: targetClientId,
        action,
        entity_type: entityType,
        entity_id: entityId ?? null,
        metadata,
        created_at: new Date().toISOString(),
      };

      if (mode === 'live' && supabase) {
        const { data } = await supabase
          .from('audit_logs')
          .insert({
            actor_id: currentUser.id,
            target_client_id: targetClientId,
            action,
            entity_type: entityType,
            entity_id: entityId ?? null,
            metadata,
          })
          .select()
          .single();
        if (data) {
          setAuditLogs((prev) => [{ ...(data as AuditLog), actor_name: currentUser.full_name }, ...prev]);
          return;
        }
      }
      setAuditLogs((prev) => [newLog, ...prev]);
    },
    [currentUser, mode],
  );

  // ==================== TRANSACTION HANDLERS ====================
  const handleSaveTransaction = async (payload: {
    id?: string;
    type: TransactionType;
    amount: number;
    category: string;
    merchant: string;
    description: string;
    transaction_date: string;
    receipt_document_id: string | null;
  }) => {
    if (!currentUser || !mode) return;

    if (mode === 'live' && supabase) {
      if (payload.id) {
        const { data, error } = await supabase
          .from('transactions')
          .update({
            type: payload.type,
            amount: payload.amount,
            category: payload.category,
            merchant: payload.merchant,
            description: payload.description,
            transaction_date: payload.transaction_date,
            receipt_document_id: payload.receipt_document_id,
          })
          .eq('id', payload.id)
          .select()
          .single();
        if (error || !data) throw new Error(error?.message || 'Update failed.');
        setTransactions((prev) =>
          prev.map((t) => (t.id === payload.id ? { ...(data as Transaction), amount: Number(data.amount) } : t)),
        );
        pushToast('success', t('toasts.txUpdated'));
      } else {
        const { data, error } = await supabase
          .from('transactions')
          .insert({
            client_id: currentUser.id,
            created_by: currentUser.id,
            type: payload.type,
            amount: payload.amount,
            category: payload.category,
            merchant: payload.merchant,
            description: payload.description,
            transaction_date: payload.transaction_date,
            receipt_document_id: payload.receipt_document_id,
            status: 'recorded',
          })
          .select()
          .single();
        if (error || !data) throw new Error(error?.message || 'Insert failed.');
        setTransactions((prev) => [{ ...(data as Transaction), amount: Number(data.amount) }, ...prev]);
        pushToast('success', t('toasts.txSaved'));
      }
      return;
    }

    // Demo mode state update
    if (payload.id) {
      setTransactions((prev) =>
        prev.map((t) => (t.id === payload.id ? { ...t, ...payload } : t)),
      );
      pushToast('success', t('toasts.txUpdatedDemo'));
    } else {
      const created: Transaction = {
        id: `tx-${Date.now()}`,
        client_id: currentUser.id,
        created_by: currentUser.id,
        type: payload.type,
        amount: payload.amount,
        category: payload.category,
        merchant: payload.merchant,
        description: payload.description,
        transaction_date: payload.transaction_date,
        status: 'recorded',
        receipt_document_id: payload.receipt_document_id,
        created_at: new Date().toISOString(),
      };
      setTransactions((prev) => [created, ...prev]);
      pushToast('success', t('toasts.txAddedDemo'));
    }
  };

  const handleDeleteTransaction = async (id: string) => {
    if (!mode) return;
    if (mode === 'live' && supabase) {
      const { error } = await supabase.from('transactions').delete().eq('id', id);
      if (error) {
        pushToast('error', t('toasts.txDeleteFailed'), error.message);
        return;
      }
    }
    setTransactions((prev) => prev.filter((t) => t.id !== id));
    pushToast('success', t('toasts.txDeleted'));
  };

  const handleVerifyTransaction = async (txId: string) => {
    if (!currentUser || !mode) return;
    const target = transactions.find((t) => t.id === txId);
    if (!target) return;

    if (mode === 'live' && supabase) {
      const { error } = await supabase
        .from('transactions')
        .update({
          status: 'verified',
          verified_by: currentUser.id,
          verified_at: new Date().toISOString(),
        })
        .eq('id', txId);
      if (error) {
        pushToast('error', t('toasts.verificationFailed'), error.message);
        return;
      }
    }
    setTransactions((prev) =>
      prev.map((t) =>
        t.id === txId
          ? { ...t, status: 'verified', verified_by: currentUser.id, verified_at: new Date().toISOString() }
          : t,
      ),
    );
    await appendAudit('transaction_verified', 'transaction', target.client_id, { merchant: target.merchant }, txId);
    pushToast('success', t('toasts.txVerified'), t('toasts.txVerifiedDesc'));
  };

  // ==================== DOCUMENT & AI EXTRACTION HANDLERS ====================
  const refreshLiveWorkspace = useCallback(async () => {
    if (!currentUser || mode !== 'live' || !supabase) return;
    const liveData = await loadLiveWorkspaceData(currentUser);
    setTransactions(liveData.transactions);
    setDocuments(liveData.documents);
    setExtractions(liveData.extractions);
    setAuditLogs(liveData.auditLogs);
    setStatementImports(liveData.statementImports);
    setBankStatementImportReady(liveData.bankStatementImportReady);
  }, [currentUser, mode]);

  const handleRunExtraction = async (doc: FinancialDocument): Promise<boolean> => {
    if (!currentUser || !mode) return false;

    setDocuments((prev) => prev.map((d) => (d.id === doc.id ? { ...d, status: 'Processing' } : d)));
    try {
      const { extraction, source } = await invokeDocumentExtraction({ mode, document: doc });

      if (mode === 'live' && supabase) {
        const liveData = await loadLiveWorkspaceData(currentUser);
        setDocuments(liveData.documents);
        setExtractions(liveData.extractions);
        setTransactions(liveData.transactions);
        setAuditLogs(liveData.auditLogs);
        setStatementImports(liveData.statementImports);
        setBankStatementImportReady(liveData.bankStatementImportReady);
      } else {
        const isExtractedStatement =
          doc.document_type === 'statement' ||
          extraction.raw_ai_payload?.extraction_mode === 'statement_multi' ||
          extraction.raw_ai_payload?.detected_document_type === 'statement';

        const newExt: DocumentExtraction = {
          id: extraction.id || `ext-${Date.now()}`,
          document_id: doc.id,
          client_id: doc.client_id,
          suggested_transaction_type: isExtractedStatement
            ? null
            : (extraction.suggested_transaction_type ?? (doc.document_type === 't4' ? 'income' : 'expense')),
          suggested_date: extraction.suggested_date ?? new Date().toISOString().slice(0, 10),
          suggested_amount: isExtractedStatement ? null : (extraction.suggested_amount ?? null),
          suggested_merchant: extraction.suggested_merchant ?? null,
          suggested_category: isExtractedStatement ? null : (extraction.suggested_category ?? null),
          suggested_income: extraction.suggested_income ?? null,
          suggested_tax_deducted: extraction.suggested_tax_deducted ?? null,
          suggested_subtotal: isExtractedStatement ? null : parseOptionalNonNegativeNumber(extraction.suggested_subtotal),
          suggested_tax_amount: isExtractedStatement ? null : parseOptionalNonNegativeNumber(extraction.suggested_tax_amount),
          suggested_tax_breakdown: isExtractedStatement ? [] : normalizeTaxBreakdown(extraction.suggested_tax_breakdown),
          suggested_currency:
            typeof extraction.suggested_currency === 'string'
              ? extraction.suggested_currency.trim().toUpperCase()
              : null,
          line_items: isExtractedStatement ? [] : normalizeLineItems(extraction.line_items),
          invoice_number:
            typeof extraction.invoice_number === 'string' && extraction.invoice_number.trim()
              ? extraction.invoice_number.trim()
              : null,
          customer_name:
            typeof extraction.customer_name === 'string' && extraction.customer_name.trim()
              ? extraction.customer_name.trim()
              : null,
          issue_date:
            typeof extraction.issue_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(extraction.issue_date)
              ? extraction.issue_date
              : doc.document_type === 'invoice'
                ? (extraction.suggested_date ?? null)
                : null,
          due_date:
            typeof extraction.due_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(extraction.due_date)
              ? extraction.due_date
              : null,
          payment_status:
            doc.document_type === 'invoice'
              ? (normalizeInvoicePaymentStatus(extraction.payment_status) ?? 'unknown')
              : null,
          amount_paid:
            doc.document_type === 'invoice' ? parseOptionalNonNegativeNumber(extraction.amount_paid) : null,
          balance_due:
            doc.document_type === 'invoice' ? parseOptionalNonNegativeNumber(extraction.balance_due) : null,
          raw_ai_payload:
            extraction.raw_ai_payload && typeof extraction.raw_ai_payload === 'object'
              ? extraction.raw_ai_payload
              : null,
          summary_note: extraction.summary_note || 'AI extraction completed. Human review required.',
          created_at: new Date().toISOString(),
        };

        setExtractions((prev) => [newExt, ...prev.filter((e) => e.document_id !== doc.id)]);
        setDocuments((prev) =>
          prev.map((d) =>
            d.id === doc.id
              ? {
                  ...d,
                  document_type: isExtractedStatement ? 'statement' : d.document_type,
                  status: 'Review Required',
                }
              : d,
          ),
        );
        await appendAudit('document_ai_extracted', 'document', doc.client_id, { file_name: doc.file_name, source }, doc.id);
      }

      pushToast(
        'success',
        t('toasts.extractionFoundDetails'),
        t('toasts.extractionFoundDetailsDesc', { source }),
      );
      return true;
    } catch (err) {
      const markFailedLocally = () =>
        setDocuments((prev) => prev.map((d) => (d.id === doc.id ? { ...d, status: 'Failed' } : d)));
      if (mode === 'live' && supabase) {
        try {
          const liveData = await loadLiveWorkspaceData(currentUser);
          // If the server is still mid-run after a client timeout, don't leave the card spinning:
          // show it as Failed (retryable); the next reload reflects whatever the server finishes with.
          setDocuments(
            liveData.documents.map((d) =>
              d.id === doc.id && d.status === 'Processing' ? { ...d, status: 'Failed' } : d,
            ),
          );
          setExtractions(liveData.extractions);
        } catch {
          markFailedLocally();
        }
      } else {
        markFailedLocally();
      }
      if (err instanceof ExtractionTimeoutError) {
        pushToast('error', t('shell.extraction.timeoutTitle'), t('shell.extraction.timeoutDesc'));
      } else {
        pushToast(
          'error',
          t('toasts.extractionFailed'),
          err instanceof Error ? err.message : t('toasts.extractionFailedDesc'),
        );
      }
      return false;
    }
  };


  const handleVerifyBankStatement = async (doc: FinancialDocument) => {
    if (!currentUser || !mode) {
      throw new Error('Authentication required to verify bank statement transactions.');
    }
    if (currentUser.role !== 'admin') {
      throw new Error('Only an assigned administrator can verify imported bank statement transactions.');
    }
    if (doc.document_type !== 'statement') {
      throw new Error('Batch bank statement verification only applies to statement documents.');
    }
    if (doc.status === 'Confirmed') {
      throw new Error('This bank statement is already Confirmed.');
    }

    if (mode === 'live' && supabase) {
      try {
        const result = await verifyLiveBankStatementTransactions({
          documentId: doc.id,
          clientId: doc.client_id,
          fileName: doc.file_name,
          adminId: currentUser.id,
        });

        const liveData = await loadLiveWorkspaceData(currentUser);
        setTransactions(liveData.transactions);
        setDocuments(liveData.documents);
        setExtractions(liveData.extractions);
        setAuditLogs(liveData.auditLogs);
        setStatementImports(liveData.statementImports);
        setBankStatementImportReady(liveData.bankStatementImportReady);

        const refreshedDoc = liveData.documents.find((d) => d.id === doc.id);
        if (!refreshedDoc || refreshedDoc.status !== 'Confirmed') {
          throw new Error(
            'Statement verification did not persist as Confirmed in Supabase. Check assigned-admin permissions and try again.',
          );
        }

        pushToast(
          'success',
          result.total_imported_count === 1
            ? t('toasts.statementVerifiedOne')
            : t('toasts.statementVerifiedOther', { count: result.total_imported_count }),
          t('toasts.statementVerifiedDesc', { fileName: doc.file_name }),
        );
        return;
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to verify imported bank statement transactions.';
        pushToast('error', t('toasts.statementVerificationFailed'), msg);
        throw new Error(msg);
      }
    }

    // Demo Mode fallback: mark linked statement transactions verified without changing amounts
    const linkedTxIds = Array.from(
      new Set(
        statementImports
          .filter((imp) => imp.document_id === doc.id)
          .map((imp) => imp.transaction_id),
      ),
    );
    if (linkedTxIds.length === 0) {
      throw new Error('No imported bank statement transactions were found for this document.');
    }

    const verifiedAt = new Date().toISOString();
    const linkedSet = new Set(linkedTxIds);
    const newlyVerifiedCount = transactions.filter(
      (t) => linkedSet.has(t.id) && t.status !== 'verified',
    ).length;

    setTransactions((prev) =>
      prev.map((t) =>
        linkedSet.has(t.id)
          ? {
              ...t,
              status: 'verified',
              verified_by: t.verified_by ?? currentUser.id,
              verified_at: t.verified_at ?? verifiedAt,
            }
          : t,
      ),
    );
    setExtractions((prev) =>
      prev.map((e) =>
        e.document_id === doc.id
          ? {
              ...e,
              reviewed_by: e.reviewed_by ?? currentUser.id,
              reviewed_at: e.reviewed_at ?? verifiedAt,
            }
          : e,
      ),
    );
    setDocuments((prev) =>
      prev.map((d) => (d.id === doc.id ? { ...d, status: 'Confirmed' } : d)),
    );

    await appendAudit(
      'admin_verified_bank_statement',
      'document',
      doc.client_id,
      {
        document_id: doc.id,
        file_name: doc.file_name,
        total_imported_count: linkedTxIds.length,
        newly_verified_count: newlyVerifiedCount,
        transaction_ids: linkedTxIds,
      },
      doc.id,
    );

    pushToast(
      'success',
      linkedTxIds.length === 1
        ? t('toasts.statementVerifiedOne')
        : t('toasts.statementVerifiedOther', { count: linkedTxIds.length }),
      t('toasts.statementVerifiedDesc', { fileName: doc.file_name }),
    );
  };

  const handleConfirmExtraction = async (params: {
    document: FinancialDocument;
    extractionId?: string;
    documentType?: DocumentType;
    type: TransactionType;
    date: string;
    amount: number;
    merchant: string;
    category: string;
    income: number | null;
    taxDeducted: number | null;
    subtotal?: number | null;
    taxAmount?: number | null;
    taxBreakdown?: TaxBreakdownItem[];
    currency?: string | null;
    lineItems?: ExtractedLineItem[];
    invoiceNumber?: string | null;
    customerName?: string | null;
    issueDate?: string | null;
    dueDate?: string | null;
    paymentStatus?: InvoicePaymentStatus | null;
    amountPaid?: number | null;
    balanceDue?: number | null;
    paymentDate?: string | null;
    createVerifiedTransaction: boolean;
  }) => {
    if (!currentUser || !mode) return;
    const { document: doc } = params;
    const effectiveDocType: DocumentType = params.documentType ?? doc.document_type;
    const isInvoice = effectiveDocType === 'invoice';

    const sanitizedLineItems = normalizeLineItems(params.lineItems ?? []);
    const sanitizedTaxBreakdown = normalizeTaxBreakdown(params.taxBreakdown ?? []);
    const sanitizedSubtotal = parseOptionalNonNegativeNumber(params.subtotal);
    const sanitizedTaxAmount = parseOptionalNonNegativeNumber(params.taxAmount);
    const cleanCurrency =
      typeof params.currency === 'string' && /^[A-Z]{3}$/.test(params.currency.trim().toUpperCase())
        ? params.currency.trim().toUpperCase()
        : null;

    // Invoice metadata & obligation safeguards (never assume an invoice is paid)
    const cleanInvoiceNumber = isInvoice && params.invoiceNumber?.trim() ? params.invoiceNumber.trim() : null;
    const cleanCustomerName = isInvoice && params.customerName?.trim() ? params.customerName.trim() : null;
    const cleanIssueDate = isInvoice ? (params.issueDate?.trim() || params.date) : null;
    const cleanDueDate = isInvoice && params.dueDate?.trim() ? params.dueDate.trim() : null;
    const effectivePaymentStatus: InvoicePaymentStatus | null = isInvoice
      ? (params.paymentStatus ?? 'unknown')
      : null;

    let cleanAmountPaid: number | null = null;
    let cleanBalanceDue: number | null = null;
    if (isInvoice) {
      if (effectivePaymentStatus === 'paid') {
        cleanAmountPaid = parseOptionalNonNegativeNumber(params.amountPaid) ?? params.amount;
        cleanBalanceDue = parseOptionalNonNegativeNumber(params.balanceDue) ?? 0;
      } else if (effectivePaymentStatus === 'unpaid') {
        cleanAmountPaid = 0;
        cleanBalanceDue = parseOptionalNonNegativeNumber(params.balanceDue) ?? params.amount;
      } else if (effectivePaymentStatus === 'partially_paid') {
        cleanAmountPaid = parseOptionalNonNegativeNumber(params.amountPaid) ?? 0;
        cleanBalanceDue =
          parseOptionalNonNegativeNumber(params.balanceDue) ??
          Math.max(Math.round((params.amount - cleanAmountPaid) * 100) / 100, 0);
      } else {
        cleanAmountPaid = parseOptionalNonNegativeNumber(params.amountPaid);
        cleanBalanceDue = parseOptionalNonNegativeNumber(params.balanceDue) ?? params.amount;
      }
    }

    // Hard safeguard: unpaid / partially_paid / unknown invoices NEVER auto-create a paid expense transaction
    const allowCreateTx = isInvoice
      ? effectivePaymentStatus === 'paid' && params.createVerifiedTransaction
      : params.createVerifiedTransaction;

    // Actual payment date (YYYY-MM-DD) is ONLY supplied when confirming a Paid in Full invoice with payment recording.
    // Never automatically substitute the invoice issue date or today's date.
    const rawPaymentDate = typeof params.paymentDate === 'string' ? params.paymentDate.trim() : '';
    const cleanPaymentDate =
      isInvoice &&
      effectivePaymentStatus === 'paid' &&
      allowCreateTx &&
      /^\d{4}-\d{2}-\d{2}$/.test(rawPaymentDate)
        ? rawPaymentDate
        : null;

    const txDescription = isInvoice
      ? cleanInvoiceNumber
        ? `Invoice #${cleanInvoiceNumber} payment (${doc.file_name})`
        : `Invoice payment (${doc.file_name})`
      : sanitizedLineItems.length > 0
        ? `Confirmed from ${doc.file_name} (${sanitizedLineItems.length} line ${sanitizedLineItems.length === 1 ? 'item' : 'items'})`
        : `Confirmed from ${doc.file_name}`;

    // Strictly enforce AT MOST ONE linked transaction per receipt/invoice grand total
    const existingLinkedTx = transactions.find(
      (t) => t.receipt_document_id === doc.id && t.client_id === doc.client_id,
    );

    // Enforce backend paid-invoice requirements before calling RPC or mutating state
    if (isInvoice && effectivePaymentStatus === 'paid' && doc.status !== 'Confirmed') {
      const requiresPaymentInput = currentUser.role === 'admin' || !existingLinkedTx;
      if (requiresPaymentInput) {
        if (!params.createVerifiedTransaction) {
          throw new Error(
            'Recording a paid ledger transaction is required when confirming an invoice as Paid in Full. Enable payment recording or change Payment Status to Unpaid or Unknown.',
          );
        }
        if (!cleanPaymentDate) {
          throw new Error(
            'An explicit Actual Payment Date (YYYY-MM-DD) is required when confirming a Paid in Full invoice. The invoice issue date is never used automatically.',
          );
        }
      }
    }

    let linkedTxId: string | null = existingLinkedTx?.id ?? null;
    let nextDocStatus: FinancialDocument['status'] = doc.status;

    if (mode === 'live' && supabase) {
      if (currentUser.role === 'admin') {
        // Admin workflow: invoke controlled SECURITY DEFINER RPC (schema v3 + itemized migration)
        const effectiveAdminDate =
          isInvoice && cleanPaymentDate ? cleanPaymentDate : params.date;
        const rpcPayload = {
          p_document_id: doc.id,
          p_type: params.type,
          p_date: effectiveAdminDate,
          p_amount: params.amount,
          p_merchant: params.merchant,
          p_category: params.category,
          p_income: params.income,
          p_tax_deducted: params.taxDeducted,
          p_create_verified_transaction: allowCreateTx,
          p_subtotal: sanitizedSubtotal,
          p_tax_amount: sanitizedTaxAmount,
          p_tax_breakdown: sanitizedTaxBreakdown,
          p_currency: cleanCurrency,
          p_line_items: sanitizedLineItems,
        };

        let rpcData: unknown = null;
        let rpcErr: { code?: string; message: string } | null = null;

        if (isInvoice && cleanPaymentDate) {
          const withPaymentDate = await supabase.rpc('approve_document_extraction', {
            ...rpcPayload,
            p_date: cleanIssueDate ?? params.date,
            p_payment_date: cleanPaymentDate,
          });
          rpcData = withPaymentDate.data;
          rpcErr = withPaymentDate.error;

          if (
            rpcErr &&
            (rpcErr.code === '42883' ||
              rpcErr.code === 'PGRST202' ||
              rpcErr.message.toLowerCase().includes('could not find the function'))
          ) {
            const itemizedAttempt = await supabase.rpc('approve_document_extraction', rpcPayload);
            rpcData = itemizedAttempt.data;
            rpcErr = itemizedAttempt.error;
          }
        } else {
          const itemizedAttempt = await supabase.rpc('approve_document_extraction', rpcPayload);
          rpcData = itemizedAttempt.data;
          rpcErr = itemizedAttempt.error;
        }

        // Fallback to 9-arg schema v3 signature if 20261120_itemized_extractions.sql is not yet applied
        if (
          rpcErr &&
          (rpcErr.code === '42883' ||
            rpcErr.code === 'PGRST202' ||
            rpcErr.message.toLowerCase().includes('could not find the function'))
        ) {
          const fallback = await supabase.rpc('approve_document_extraction', {
            p_document_id: doc.id,
            p_type: params.type,
            p_date: effectiveAdminDate,
            p_amount: params.amount,
            p_merchant: params.merchant,
            p_category: params.category,
            p_income: params.income,
            p_tax_deducted: params.taxDeducted,
            p_create_verified_transaction: allowCreateTx && !existingLinkedTx,
          });
          rpcData = fallback.data;
          rpcErr = fallback.error;
        }

        if (rpcErr) {
          const errMsg = rpcErr.message || 'Supabase rejected document approval.';
          pushToast('error', t('toasts.approvalFailed'), errMsg);
          throw new Error(errMsg);
        }

        const rpcObj = rpcData && typeof rpcData === 'object' ? (rpcData as Record<string, unknown>) : null;
        if (typeof rpcObj?.confirmed_transaction_id === 'string') {
          linkedTxId = rpcObj.confirmed_transaction_id;
        }

        // Refresh authorized workspace records directly from Supabase (source of truth)
        const liveData = await loadLiveWorkspaceData(currentUser);
        setTransactions(liveData.transactions);
        setDocuments(liveData.documents);
        setExtractions(liveData.extractions);
        setAuditLogs(liveData.auditLogs);

        const refreshedDoc = liveData.documents.find((d) => d.id === doc.id);
        if (!refreshedDoc || refreshedDoc.status !== 'Confirmed') {
          const statusMsg = `Document approval did not transition status to Confirmed in Supabase (current status: ${refreshedDoc?.status ?? 'unknown'}).`;
          pushToast('error', t('toasts.confirmationIncomplete'), statusMsg);
          throw new Error(statusMsg);
        }

        pushToast(
          'success',
          t('toasts.docApprovedConfirmed'),
          linkedTxId
            ? t('toasts.docApprovedDescLinked')
            : t('toasts.docApprovedDescNoLinked'),
        );
        return;
      }

      // Client workflow (Live Mode): invoke controlled SECURITY DEFINER RPC `confirm_client_document_extraction`
      const baseClientPayload = {
        p_document_id: doc.id,
        p_type: params.type,
        p_date: cleanIssueDate ?? params.date,
        p_amount: params.amount,
        p_merchant: params.merchant,
        p_category: params.category,
        p_income: params.income,
        p_tax_deducted: params.taxDeducted,
        p_create_recorded_transaction: allowCreateTx,
        p_subtotal: sanitizedSubtotal,
        p_tax_amount: sanitizedTaxAmount,
        p_tax_breakdown: sanitizedTaxBreakdown,
        p_currency: cleanCurrency,
        p_line_items: sanitizedLineItems,
      };

      let { data: rpcData, error: rpcErr } = await supabase.rpc('confirm_client_document_extraction', {
        ...baseClientPayload,
        p_document_type: effectiveDocType,
        p_invoice_number: cleanInvoiceNumber,
        p_customer_name: cleanCustomerName,
        p_issue_date: cleanIssueDate,
        p_due_date: cleanDueDate,
        p_payment_status: effectivePaymentStatus,
        p_amount_paid: cleanAmountPaid,
        p_balance_due: cleanBalanceDue,
        p_payment_date: cleanPaymentDate,
      });

      // Graceful backward compatibility for non-invoice receipts if 20261121_invoice_processing.sql is not yet applied
      const isSignatureMismatch =
        rpcErr &&
        (rpcErr.code === '42883' ||
          rpcErr.code === 'PGRST202' ||
          rpcErr.message.toLowerCase().includes('could not find the function'));

      if (isSignatureMismatch && !isInvoice && effectiveDocType === doc.document_type) {
        const fallback = await supabase.rpc('confirm_client_document_extraction', baseClientPayload);
        rpcData = fallback.data;
        rpcErr = fallback.error;
      }

      if (rpcErr) {
        const isMissingRpc =
          rpcErr.code === '42883' ||
          rpcErr.code === 'PGRST202' ||
          rpcErr.message.toLowerCase().includes('confirm_client_document_extraction');
        const errMsg = isMissingRpc
          ? `${rpcErr.message} Apply supabase/migrations/20261121_invoice_processing.sql in your Supabase SQL Editor to enable invoice metadata, unpaid obligation saving, and document type preservation.`
          : rpcErr.message || 'Supabase rejected document confirmation.';
        pushToast('error', t('toasts.confirmationFailed'), errMsg);
        throw new Error(errMsg);
      }

      const rpcObj = rpcData && typeof rpcData === 'object' ? (rpcData as Record<string, unknown>) : null;
      const createdTx = Boolean(rpcObj?.created_transaction);
      const updatedTx = Boolean(rpcObj?.updated_transaction);
      if (typeof rpcObj?.linked_transaction_id === 'string') {
        linkedTxId = rpcObj.linked_transaction_id;
      }

      // Immediately refresh document, extraction, and transaction state directly from Supabase
      const liveData = await loadLiveWorkspaceData(currentUser);
      setTransactions(liveData.transactions);
      setDocuments(liveData.documents);
      setExtractions(liveData.extractions);
      setAuditLogs(liveData.auditLogs);

      const refreshedDoc = liveData.documents.find((d) => d.id === doc.id);
      if (!refreshedDoc || (refreshedDoc.status !== 'Client Confirmed' && refreshedDoc.status !== 'Confirmed')) {
        const statusMsg = `Confirmation did not persist in Supabase (current status: ${refreshedDoc?.status ?? 'unknown'}).`;
        pushToast('error', t('toasts.confirmationDidNotPersist'), statusMsg);
        throw new Error(statusMsg);
      }

      pushToast(
        'success',
        isInvoice ? t('toasts.invoiceConfirmed') : t('toasts.docConfirmed'),
        isInvoice && effectivePaymentStatus !== 'paid'
          ? t('toasts.obligationSavedDesc', {
              status:
                effectivePaymentStatus === 'unpaid'
                  ? 'unpaid'
                  : effectivePaymentStatus === 'partially_paid'
                    ? 'partially paid'
                    : 'unknown',
            })
          : createdTx
            ? t('toasts.createdTxDesc')
            : updatedTx
              ? t('toasts.updatedTxDesc')
              : t('toasts.savedClientConfirmed'),
      );
      return;
    }

    // Demo Mode: mirrors Live Mode role & invoice rules strictly
    const isAdminActor = currentUser.role === 'admin';
    const demoTxDate = isInvoice && cleanPaymentDate ? cleanPaymentDate : (cleanIssueDate ?? params.date);
    let demoUpdatedExistingTx = false;
    if (allowCreateTx || existingLinkedTx) {
      if (existingLinkedTx) {
        linkedTxId = existingLinkedTx.id;
        // Clients may update an existing recorded transaction in place when allowed; never modify a verified one
        if (isAdminActor || (existingLinkedTx.status === 'recorded' && allowCreateTx)) {
          demoUpdatedExistingTx = true;
          setTransactions((prev) =>
            prev.map((t) =>
              t.id === existingLinkedTx.id
                ? {
                    ...t,
                    type: params.type,
                    amount: params.amount,
                    category: params.category,
                    merchant: params.merchant,
                    description: txDescription,
                    transaction_date: demoTxDate,
                    status: isAdminActor ? 'verified' : t.status,
                    verified_by: isAdminActor ? currentUser.id : (t.verified_by ?? null),
                    verified_at: isAdminActor ? new Date().toISOString() : (t.verified_at ?? null),
                  }
                : t,
            ),
          );
        }
      } else if (allowCreateTx) {
        linkedTxId = `tx-${Date.now()}`;
        const newTx: Transaction = {
          id: linkedTxId,
          client_id: doc.client_id,
          created_by: currentUser.id,
          type: params.type,
          amount: params.amount,
          category: params.category,
          merchant: params.merchant,
          description: txDescription,
          transaction_date: demoTxDate,
          status: isAdminActor ? 'verified' : 'recorded',
          receipt_document_id: doc.id,
          verified_by: isAdminActor ? currentUser.id : null,
          verified_at: isAdminActor ? new Date().toISOString() : null,
          created_at: new Date().toISOString(),
        };
        setTransactions((prev) => [newTx, ...prev]);
      }
    }

    nextDocStatus = isAdminActor ? 'Confirmed' : 'Client Confirmed';

    setDocuments((prev) =>
      prev.map((d) =>
        d.id === doc.id ? { ...d, document_type: effectiveDocType, status: nextDocStatus } : d,
      ),
    );
    setExtractions((prev) => {
      const existing = prev.find((e) => e.document_id === doc.id);
      const updated: DocumentExtraction = {
        id: existing?.id || params.extractionId || `ext-${Date.now()}`,
        document_id: doc.id,
        client_id: doc.client_id,
        suggested_transaction_type: params.type,
        suggested_date: cleanIssueDate ?? params.date,
        suggested_amount: params.amount,
        suggested_merchant: params.merchant,
        suggested_category: params.category,
        suggested_income: params.income,
        suggested_tax_deducted: params.taxDeducted,
        suggested_subtotal: sanitizedSubtotal,
        suggested_tax_amount: sanitizedTaxAmount,
        suggested_tax_breakdown: sanitizedTaxBreakdown,
        suggested_currency: cleanCurrency,
        line_items: sanitizedLineItems,
        invoice_number: isInvoice ? cleanInvoiceNumber : (existing?.invoice_number ?? null),
        customer_name: isInvoice ? cleanCustomerName : (existing?.customer_name ?? null),
        issue_date: isInvoice ? cleanIssueDate : (existing?.issue_date ?? null),
        due_date: isInvoice ? cleanDueDate : (existing?.due_date ?? null),
        payment_status: isInvoice ? effectivePaymentStatus : (existing?.payment_status ?? null),
        amount_paid: isInvoice ? cleanAmountPaid : (existing?.amount_paid ?? null),
        balance_due: isInvoice ? cleanBalanceDue : (existing?.balance_due ?? null),
        payment_recorded_at:
          isInvoice && allowCreateTx ? new Date().toISOString() : (existing?.payment_recorded_at ?? null),
        raw_ai_payload: existing?.raw_ai_payload ?? null,
        summary_note: existing?.summary_note || 'Reviewed and confirmed.',
        reviewed_by: isAdminActor ? currentUser.id : (existing?.reviewed_by ?? null),
        reviewed_at: isAdminActor ? new Date().toISOString() : (existing?.reviewed_at ?? null),
        confirmed_transaction_id:
          isAdminActor ? (linkedTxId ?? existing?.confirmed_transaction_id ?? null) : (existing?.confirmed_transaction_id ?? null),
        created_at: existing?.created_at || new Date().toISOString(),
      };
      return [updated, ...prev.filter((e) => e.document_id !== doc.id)];
    });

    await appendAudit(
      isAdminActor ? 'document_extraction_reviewed' : 'document_extraction_confirmed',
      'document',
      doc.client_id,
      {
        file_name: doc.file_name,
        document_type: effectiveDocType,
        payment_status: effectivePaymentStatus,
        payment_date: cleanPaymentDate,
        amount_cad: params.amount,
        line_item_count: sanitizedLineItems.length,
        created_linked_tx: Boolean(linkedTxId && !existingLinkedTx),
        status: nextDocStatus,
      },
      doc.id,
    );

    pushToast(
      'success',
      isAdminActor
        ? t('toasts.docApprovedConfirmed')
        : isInvoice
          ? t('toasts.invoiceConfirmed')
          : t('toasts.docConfirmed'),
      isAdminActor
        ? linkedTxId
          ? t('toasts.docApprovedDemoDescLinked')
          : t('toasts.docApprovedDemoDescNoLinked')
        : isInvoice && effectivePaymentStatus !== 'paid'
          ? t('toasts.obligationSavedDemoDesc')
          : linkedTxId && !existingLinkedTx
            ? t('toasts.createdTxDemoDesc')
            : demoUpdatedExistingTx
              ? t('toasts.updatedTxDemoDesc')
              : t('toasts.savedClientConfirmedDemo'),
    );
  };


  const dashboardSummarySnapshot = useMemo(
    () =>
      calculateDashboardSummary(scopedTransactions, {
        taxYear: selectedTaxYear,
        period: dashboardPeriod,
        customStart: dashboardCustomStart,
        customEnd: dashboardCustomEnd,
      }),
    [scopedTransactions, selectedTaxYear, dashboardPeriod, dashboardCustomStart, dashboardCustomEnd],
  );

  // ==================== AI TAX ASSISTANT HANDLERS ====================
  const handleSendChatMessage = async (text: string) => {
    if (!currentUser || !mode) return;

    const userMsg: ChatMessage = {
      id: `chat-u-${Date.now()}`,
      user_id: currentUser.id,
      role: 'user',
      content: text,
      citations: [],
      created_at: new Date().toISOString(),
    };
    setChatMessages((prev) => [...prev, userMsg]);

    // Use the exact same summary function + taxYear + period filter as Dashboard KPIs
    const pennySnapshot = calculateDashboardSummary(scopedTransactions, {
      taxYear: selectedTaxYear,
      period: dashboardPeriod,
      customStart: dashboardCustomStart,
      customEnd: dashboardCustomEnd,
    });

    const userSummary = {
      province: currentUser.province,
      taxYear: selectedTaxYear,
      period: dashboardPeriod,
      customStart: pennySnapshot.customStart,
      customEnd: pennySnapshot.customEnd,
      periodLabel: pennySnapshot.periodLabel,
      verifiedIncome: pennySnapshot.summary.verifiedIncome,
      verifiedExpenses: pennySnapshot.summary.verifiedExpenses,
      totalIncome: pennySnapshot.summary.totalIncome,
      totalExpenses: pennySnapshot.summary.totalExpenses,
      incomeMinusExpenses: pennySnapshot.summary.incomeMinusExpenses,
      totalDeductionsCredits: pennySnapshot.summary.totalDeductionsCredits,
      transactionCount: pennySnapshot.transactionCount,
      topCategories: pennySnapshot.topCategories,
    };

    // Consistency guard: log an error if Penny's context totals ever differ from Dashboard KPI totals
    verifyPennyMatchesDashboardTotals(userSummary, dashboardSummarySnapshot, 'Penny request context');

    const result = await invokeTaxAssistant({
      mode,
      message: text,
      history: scopedChatMessages.map((m) => ({ role: m.role, content: m.content })),
      language: i18n.language,
      userSummary,
    });

    if (result.contextSummary) {
      verifyPennyMatchesDashboardTotals(
        result.contextSummary,
        dashboardSummarySnapshot,
        `Penny response context (${result.source})`,
      );
    }

    const assistantMsg: ChatMessage = {
      id: `chat-a-${Date.now()}`,
      user_id: currentUser.id,
      role: 'assistant',
      content: result.reply,
      citations: result.citations,
      created_at: new Date().toISOString(),
    };
    setChatMessages((prev) => [...prev, assistantMsg]);
  };

  // ==================== APPOINTMENTS & RESEND EMAIL WORKFLOW ====================

  const recordNotificationAndEmail = async (params: {
    recipient: UserProfile;
    type: PortalNotification['type'];
    title: string;
    message: string;
    emailEventType: 'appointment_updated' | 'missing_document_request';
    appointmentId?: string;
  }) => {
    if (!currentUser || !mode) return;

    const emailRes = await invokeNotificationEmail({
      mode,
      clientId: params.recipient.id,
      eventType: params.emailEventType,
      appointmentId: params.appointmentId,
    });

    const newNotif: PortalNotification = {
      id: `notif-${Date.now()}`,
      recipient_id: params.recipient.id,
      sender_id: currentUser.id,
      type: params.type,
      title: params.title,
      message: params.message,
      email_delivery_status: emailRes.emailStatus,
      is_read: false,
      created_at: new Date().toISOString(),
    };

    if (mode === 'live' && supabase) {
      const { data } = await supabase
        .from('notifications')
        .insert({
          recipient_id: params.recipient.id,
          sender_id: currentUser.id,
          type: params.type,
          title: params.title,
          message: params.message,
          email_delivery_status: emailRes.emailStatus,
        })
        .select()
        .single();
      if (data) setNotifications((prev) => [data as PortalNotification, ...prev]);
    } else {
      setNotifications((prev) => [newNotif, ...prev]);
    }

    if (emailRes.delivered) {
      pushToast('success', t('toasts.emailSent'), emailRes.message);
    } else if (emailRes.emailStatus === 'skipped' || emailRes.emailStatus === 'not_configured') {
      // Treat skipped / not_configured like unconfigured without showing an error toast
    } else {
      pushToast(
        'warning',
        t('toasts.emailWarningTitle'),
        emailRes.message,
      );
    }
  };

  // ==================== CLIENT EMAIL INQUIRY HANDLERS (RPC-ONLY) ====================

  const handleAnswerClientInquiry = async (params: {
    inquiry: ClientInquiry;
    reply: string;
    status: 'answered' | 'closed';
  }) => {
    if (!currentUser || !mode) {
      throw new Error('Authentication required to respond to inquiries.');
    }
    if (currentUser.role !== 'admin') {
      throw new Error('Only assigned administrators may answer or close client inquiries.');
    }

    const { inquiry, reply, status } = params;

    if (mode === 'live' && supabase) {
      const updated = await answerLiveClientInquiry({
        inquiryId: inquiry.id,
        reply,
        status,
      });

      const shouldNotifyEmail = status === 'answered' || reply.trim().length > 0;
      let emailStatus = updated?.email_delivery_status ?? inquiry.email_delivery_status;
      let emailMessage = '';
      let emailDelivered = false;

      if (shouldNotifyEmail) {
        const emailRes = await invokeInquiryNotificationEmail({
          mode: 'live',
          eventType: 'inquiry_answered',
          inquiryId: inquiry.id,
        });
        emailStatus = emailRes.emailStatus;
        emailMessage = emailRes.message;
        emailDelivered = emailRes.delivered;

        await setLiveClientInquiryEmailStatus({
          inquiryId: inquiry.id,
          status: emailRes.emailStatus,
        });
      }

      const liveData = await loadLiveWorkspaceData(currentUser);
      setClientInquiries(liveData.clientInquiries);
      setAuditLogs(liveData.auditLogs);

      if (status === 'closed' && !shouldNotifyEmail) {
        pushToast('success', t('toasts.inquiryClosed'), t('toasts.inquiryClosedDesc'));
      } else if (emailDelivered) {
        pushToast(
          'success',
          status === 'closed' ? t('toasts.replySentAndClosed') : t('toasts.replySentToClient'),
          t('toasts.replyDeliveredDesc'),
        );
      } else {
        pushToast(
          'warning',
          status === 'closed' ? t('toasts.inquiryClosedEmailNotSent') : t('toasts.replySavedEmailNotSent'),
          emailMessage || t('toasts.clientCanStillReadDesc'),
        );
      }
      return;
    }

    // Demo Mode update
    const now = new Date().toISOString();
    setClientInquiries((prev) =>
      prev.map((item) =>
        item.id === inquiry.id
          ? {
              ...item,
              status,
              admin_reply: reply.trim() ? reply.trim() : item.admin_reply,
              responded_at: reply.trim() ? now : item.responded_at,
              updated_at: now,
              email_delivery_status:
                status === 'answered' || reply.trim().length > 0
                  ? 'not_configured'
                  : item.email_delivery_status,
            }
          : item,
      ),
    );
    pushToast(
      'success',
      status === 'closed' ? t('toasts.demoInquiryClosed') : t('toasts.demoReplySaved'),
      t('toasts.demoInquiryDesc'),
    );
  };

  const handleAdminConfirmAppointment = async (apt: Appointment) => {
    if (!mode) return;
    if (mode === 'live' && supabase) {
      const { error } = await supabase
        .from('appointments')
        .update({ status: 'Confirmed' })
        .eq('id', apt.id);
      if (error) {
        pushToast('error', t('toasts.appointmentConfirmFailed'), error.message);
        return;
      }
    }
    setAppointments((prev) => prev.map((a) => (a.id === apt.id ? { ...a, status: 'Confirmed' } : a)));
    await appendAudit(
      'appointment_confirmed',
      'appointment',
      apt.client_id,
      { appointment_date: apt.appointment_date, start_time: apt.start_time },
      apt.id,
    );

    const client = profiles.find((p) => p.id === apt.client_id);
    if (client) {
      await recordNotificationAndEmail({
        recipient: client,
        type: 'appointment_confirmed',
        title: `Appointment Confirmed — ${formatShortDate(apt.appointment_date, 'en')} at ${apt.start_time}`,
        message: 'Your tax administrator has confirmed your upcoming consultation.',
        emailEventType: 'appointment_updated',
        appointmentId: apt.id,
      });
    }
  };

  const handleAdminRescheduleAppointment = async (
    apt: Appointment,
    newDate: string,
    newTime: string,
    note: string,
  ) => {
    if (!mode) return;
    if (mode === 'live' && supabase) {
      const { error } = await supabase
        .from('appointments')
        .update({
          appointment_date: newDate,
          start_time: newTime,
          status: 'Rescheduled',
          admin_notes: note || null,
        })
        .eq('id', apt.id);
      if (error) throw new Error(error.message);
    }

    setAppointments((prev) =>
      prev.map((a) =>
        a.id === apt.id
          ? {
              ...a,
              appointment_date: newDate,
              start_time: newTime,
              status: 'Rescheduled',
              admin_notes: note || null,
            }
          : a,
      ),
    );

    await appendAudit(
      'appointment_rescheduled',
      'appointment',
      apt.client_id,
      { new_date: newDate, new_time: newTime },
      apt.id,
    );

    const client = profiles.find((p) => p.id === apt.client_id);
    if (client) {
      await recordNotificationAndEmail({
        recipient: client,
        type: 'appointment_changed',
        title: `Appointment Rescheduled — ${formatShortDate(newDate, 'en')} at ${newTime}`,
        message: note || 'Your tax administrator updated the date and time of your upcoming appointment.',
        emailEventType: 'appointment_updated',
        appointmentId: apt.id,
      });
    }
  };

  const handleAdminCancelAppointment = async (apt: Appointment) => {
    if (!mode) return;
    if (mode === 'live' && supabase) {
      const { error } = await supabase
        .from('appointments')
        .update({ status: 'Cancelled' })
        .eq('id', apt.id);
      if (error) {
        pushToast('error', t('toasts.appointmentCancelFailed'), error.message);
        return;
      }
    }
    setAppointments((prev) => prev.map((a) => (a.id === apt.id ? { ...a, status: 'Cancelled' } : a)));
    await appendAudit('appointment_cancelled', 'appointment', apt.client_id, { date: apt.appointment_date }, apt.id);

    const client = profiles.find((p) => p.id === apt.client_id);
    if (client) {
      await recordNotificationAndEmail({
        recipient: client,
        type: 'appointment_changed',
        title: `Appointment Cancelled — ${formatShortDate(apt.appointment_date, 'en')}`,
        message: 'Your scheduled consultation was cancelled by your tax administrator. Please book a new time in PennyWise Pro.',
        emailEventType: 'appointment_updated',
        appointmentId: apt.id,
      });
    }
  };

  const handleRequestMissingDocument = async (payload: {
    client: UserProfile;
    documentName: string;
    instructions: string;
  }) => {
    await appendAudit('missing_document_requested', 'notification', payload.client.id, {
      document_requested: payload.documentName,
    });
    await recordNotificationAndEmail({
      recipient: payload.client,
      type: 'missing_document_request',
      title: `Missing Document Request: ${payload.documentName}`,
      message:
        payload.instructions ||
        `Please upload "${payload.documentName}" to your PennyWise Pro Document Vault when convenient.`,
      emailEventType: 'missing_document_request',
    });
  };

  // ==================== NOTIFICATIONS HANDLERS ====================

  const handleMarkNotificationRead = async (id: string) => {
    if (mode === 'live' && supabase) {
      const { error } = await supabase.from('notifications').update({ is_read: true }).eq('id', id);
      if (error) {
        pushToast('error', t('toasts.notificationUpdateFailed'), error.message);
        return;
      }
    }
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
  };

  const handleMarkAllNotificationsRead = async () => {
    if (!currentUser) return;
    const unreadIds = scopedNotifications.filter((n) => !n.is_read).map((n) => n.id);
    if (unreadIds.length === 0) return;

    if (mode === 'live' && supabase) {
      const { error } = await supabase
        .from('notifications')
        .update({ is_read: true })
        .in('id', unreadIds);
      if (error) {
        pushToast('error', t('toasts.notificationsMarkReadFailed'), error.message);
        return;
      }
    }
    setNotifications((prev) =>
      prev.map((n) => (unreadIds.includes(n.id) ? { ...n, is_read: true } : n)),
    );
    pushToast('success', t('toasts.allNotificationsMarkedRead'));
  };


  const handleClientNavigate = useCallback(
    (
      section: string,
      options?: {
        category?: string;
        type?: 'all' | TransactionType;
        taxYear?: string;
        period?: string;
        customStart?: string;
        customEnd?: string;
        prompt?: string;
        prefill?: boolean;
      },
    ) => {
      if (section === 'transactions') {
        const hasFilterOptions = Boolean(
          options?.category ||
            options?.type ||
            options?.taxYear ||
            options?.period ||
            options?.customStart ||
            options?.customEnd,
        );
        setTxInitialFilters(
          hasFilterOptions
            ? {
                category: options?.category,
                type: options?.type,
                taxYear: options?.taxYear,
                period: options?.period,
                customStart: options?.customStart,
                customEnd: options?.customEnd,
                nonce: Date.now(),
              }
            : null,
        );
      } else {
        setTxInitialFilters(null);
      }

      if (section === 'reports') {
        const hasReportFilter = Boolean(
          options?.taxYear || options?.period || options?.customStart || options?.customEnd,
        );
        setReportInitialFilters(
          hasReportFilter
            ? {
                taxYear: options?.taxYear,
                period: options?.period,
                customStart: options?.customStart,
                customEnd: options?.customEnd,
                nonce: Date.now(),
              }
            : null,
        );
      } else {
        setReportInitialFilters(null);
      }

      if (section === 'tax-center' && options?.taxYear) {
        setSelectedTaxYear(resolveSupportedTaxYear(options.taxYear));
      }

      if (section === 'assistant' && options?.prompt) {
        if (options.prefill) {
          setAssistantInitialPrompt(null);
          setAssistantPrefillPrompt(options.prompt);
        } else {
          setAssistantPrefillPrompt(null);
          setAssistantInitialPrompt(options.prompt);
        }
      }

      if (section === 'appointments') {
        setTaxTeamTabState({ tab: 'appointments', nonce: Date.now() });
        setActiveNav('tax-team');
      } else if (section === 'contact-team' || section === 'tax-team') {
        setTaxTeamTabState({ tab: 'messages', nonce: Date.now() });
        setActiveNav('tax-team');
      } else {
        setActiveNav(section);
      }
      setMobileMenuOpen(false);
      setNotificationsOpen(false);
    },
    [],
  );

  const handleAdminNavigate = useCallback(
    (
      section: string,
      options?: {
        clientId?: string;
        reviewStatus?: 'pending' | 'all' | 'confirmed';
        documentId?: string;
        appointmentStatus?: 'all' | AppointmentStatus;
        inquiryStatus?: 'all' | 'open' | 'answered' | 'closed';
        inquiryId?: string;
        txStatus?: 'all' | 'recorded' | 'verified';
      },
    ) => {
      if (options?.clientId) {
        setSelectedAdminClientId(options.clientId);
      }
      setAdminNavFilters({
        reviewStatus: options?.reviewStatus,
        documentId: options?.documentId ?? null,
        appointmentStatus: options?.appointmentStatus,
        inquiryStatus: options?.inquiryStatus,
        inquiryId: options?.inquiryId ?? null,
        txStatus: options?.txStatus,
        nonce: Date.now(),
      });
      setActiveNav(section);
      setMobileMenuOpen(false);
      setNotificationsOpen(false);
    },
    [],
  );

  // ==================== SUPERADMIN HANDLERS ====================
  const handleSuperadminAssignClient = useCallback(
    async (clientId: string, adminId: string) => {
      const clientProfile = profiles.find((p) => p.id === clientId);
      const adminProfile = profiles.find((p) => p.id === adminId);
      const clientLabel = clientProfile
        ? formatDisplayName(clientProfile.full_name, clientProfile.email)
        : 'Client';
      const adminLabel = adminProfile
        ? formatDisplayName(adminProfile.full_name, adminProfile.email)
        : 'administrator';

      try {
        if (mode === 'live' && supabase) {
          await assignClientRpc(clientId, adminId);
          const refreshed = await fetchLiveSuperadminDirectory();
          setProfiles(refreshed.profiles);
          setAssignmentHistory(refreshed.assignmentHistory);

          // Fire-and-forget advisor assignment email notification without waiting or blocking
          void invokeNotificationEmail({
            mode: 'live',
            clientId,
            eventType: 'advisor_assigned',
          }).catch(() => {});
        } else {
          const oldAdminId = clientProfile?.assigned_admin_id ?? null;
          setProfiles((prev) =>
            prev.map((p) => (p.id === clientId ? { ...p, assigned_admin_id: adminId } : p)),
          );
          setAssignmentHistory((prev) => [
            {
              id: `hist-${Date.now()}`,
              client_id: clientId,
              old_admin_id: oldAdminId,
              new_admin_id: adminId,
              changed_by: currentUser?.id ?? 'superadmin',
              changed_at: new Date().toISOString(),
            },
            ...prev,
          ]);
        }

        pushToast(
          'success',
          t('toasts.clientAssigned'),
          t('toasts.clientAssignedDesc', { client: clientLabel, admin: adminLabel }),
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not assign client.';
        pushToast('error', t('toasts.assignmentFailed'), message);
        throw new Error(message);
      }
    },
    [mode, profiles, currentUser, pushToast, t],
  );

  const handleSuperadminSetUserRole = useCallback(
    async (userId: string, nextRole: 'client' | 'admin') => {
      const targetProfile = profiles.find((p) => p.id === userId);
      const targetLabel = targetProfile
        ? formatDisplayName(targetProfile.full_name, targetProfile.email)
        : 'User';

      try {
        if (mode === 'live' && supabase) {
          await setUserRoleRpc(userId, nextRole);
          const refreshed = await fetchLiveSuperadminDirectory();
          setProfiles(refreshed.profiles);
          setAssignmentHistory(refreshed.assignmentHistory);
        } else {
          setProfiles((prev) =>
            prev.map((p) => {
              if (p.id === userId) {
                return {
                  ...p,
                  role: nextRole,
                  assigned_admin_id: nextRole === 'admin' ? null : p.assigned_admin_id,
                };
              }
              if (nextRole === 'client' && p.assigned_admin_id === userId) {
                return { ...p, assigned_admin_id: null };
              }
              return p;
            }),
          );
        }

        pushToast(
          'success',
          nextRole === 'admin' ? t('toasts.promotedToAdmin') : t('toasts.revertedToClient'),
          nextRole === 'admin'
            ? t('toasts.promotedDesc', { name: targetLabel })
            : t('toasts.revertedDesc', { name: targetLabel }),
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not update user role.';
        pushToast('error', t('toasts.roleUpdateFailed'), message);
        throw new Error(message);
      }
    },
    [mode, profiles, pushToast, t],
  );

  // ==================== NAVIGATION CONFIG ====================
  const clientNavItems: NavItem[] = [
    { id: 'dashboard', label: t('sidebar.dashboard'), icon: LayoutDashboard },
    { id: 'transactions', label: t('sidebar.transactions'), icon: Receipt },
    { id: 'tax-center', label: t('sidebar.canadianTaxCenter'), icon: Landmark },
    { id: 'documents', label: t('sidebar.documentsAi'), icon: FileText },
    { id: 'reports', label: t('sidebar.financialReports'), icon: BarChart3 },
    { id: 'assistant', label: t('sidebar.pennyAssistant'), icon: MessageSquare },
    { id: 'learn', label: t('sidebar.learn'), icon: BookOpen },
    { id: 'tax-team', label: t('sidebar.myTaxTeam'), icon: Users },
  ];

  const adminNavItems: NavItem[] = [
    { id: 'admin-dashboard', label: t('sidebar.overview'), icon: LayoutDashboard },
    { id: 'admin-clients', label: t('sidebar.assignedClients'), icon: Users },
    { id: 'admin-reviews', label: t('sidebar.documentReviews'), icon: FileCheck2 },
    { id: 'admin-appointments', label: t('sidebar.appointments'), icon: Calendar },
    { id: 'admin-inquiries', label: t('sidebar.clientInquiries'), icon: Mail, badge: openInquiryCount },
    { id: 'admin-audit', label: t('sidebar.auditRecords'), icon: Activity },
  ];

  const superadminNavItems: NavItem[] = [
    { id: 'superadmin-clients', label: t('sidebar.clients'), icon: Users },
  ];

  if (recoveryLinkExpired) {
    return (
      <>
        <PasswordRecoveryCard
          variant="expired"
          onBackToLogin={handleBackToLoginFromExpiredLink}
        />
        <ToastContainer
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        />
      </>
    );
  }

  if (recoveryMode) {
    return (
      <>
        <PasswordRecoveryCard
          variant="reset"
          onPasswordUpdated={handlePasswordRecoveryComplete}
        />
        <ToastContainer
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        />
      </>
    );
  }

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F5EF] dark:bg-[#0D1916]">
        <div className="flex flex-col items-center gap-4 text-sm text-[#56615C] dark:text-[#A5B9A5]">
          <PennyMascot mood="thinking" size="md" float />
          <div className="flex items-center gap-2.5">
            <Loader2 className="h-4 w-4 animate-spin text-[#173D35] dark:text-[#D9B66F]" />
            <span>{t('shell.loading.verifyingSession')}</span>
          </div>
        </div>
      </div>
    );
  }

  if (!currentUser || !mode) {
    return (
      <>
        <AuthScreen
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((prev) => !prev)}
          onEnterDemo={handleEnterDemo}
        />
        <ToastContainer
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        />
      </>
    );
  }

  const isSuperadmin = currentUser.role === 'superadmin';
  const isAdmin = currentUser.role === 'admin';
  const isClient = currentUser.role === 'client';
  const navItems = isSuperadmin ? superadminNavItems : isAdmin ? adminNavItems : clientNavItems;
  const isFullHeightChat = isClient && activeNav === 'assistant';

  return (
    <TopBarProvider>
      <div
        className={`${
          isFullHeightChat ? 'h-dvh overflow-hidden' : 'min-h-screen'
        } bg-gradient-to-br from-[#F9F7F1] via-[#F6F4ED] to-[#EEF3EE] text-[#1E2421] dark:from-[#0D1916] dark:via-[#0F1E1A] dark:to-[#0B1613] dark:text-[#F4F2EC]`}
      >
      <Sidebar
        mode={mode}
        isAdmin={isAdmin}
        navItems={navItems}
        activeNav={activeNav}
        collapsed={sidebarCollapsed}
        mobileMenuOpen={mobileMenuOpen}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        onCloseMobileMenu={() => setMobileMenuOpen(false)}
        onSelectNav={(itemId) => {
          if (itemId === 'transactions') setTxInitialFilters(null);
          if (itemId === 'reports') setReportInitialFilters(null);
          if (itemId.startsWith('admin-')) setAdminNavFilters(null);
          setActiveNav(itemId);
          setMobileMenuOpen(false);
        }}
        onSwitchDemoRole={handleSwitchDemoRole}
      />

      {/* Main Content Wrapper */}
      <div
        className={`flex flex-col transition-[padding] duration-200 ${
          sidebarCollapsed ? 'lg:pl-16' : 'lg:pl-60'
        } ${
          isFullHeightChat ? 'h-dvh overflow-hidden' : 'min-h-screen'
        }`}
      >
        <Header
          mode={mode}
          currentUser={currentUser}
          isAdmin={isAdmin || isSuperadmin}
          darkMode={darkMode}
          notificationsOpen={notificationsOpen}
          notifications={scopedNotifications}
          unreadNotifCount={unreadNotifCount}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onToggleNotifications={() => setNotificationsOpen((prev) => !prev)}
          onOpenNotifications={() => setNotificationsOpen(true)}
          onCloseNotifications={() => setNotificationsOpen(false)}
          onMarkNotificationRead={handleMarkNotificationRead}
          onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
          onToggleDarkMode={() => setDarkMode((prev) => !prev)}
          onNavigate={handleClientNavigate}
          onLogout={handleLogout}
        />

        {/* Main Viewport */}
        <main
          className={
            isFullHeightChat
              ? 'mx-auto flex w-full max-w-7xl min-h-0 flex-1 flex-col overflow-hidden px-3 pt-3.5 pb-3 sm:px-6 sm:pt-4 sm:pb-4'
              : 'mx-auto w-full max-w-7xl flex-1 px-3 py-4 sm:px-6 sm:py-6'
          }
        >
          {dataLoading ? (
            <div className="flex items-center justify-center py-24 text-sm text-[#56615C] dark:text-[#A5B9A5]">
              <Loader2 className="mr-2.5 h-5 w-5 animate-spin text-[#173D35] dark:text-[#D9B66F]" />
              {t('shell.loading.loadingRecords')}
            </div>
          ) : (
            <>
              {/* Client Portal Views */}
              {isClient && activeNav === 'dashboard' && (
                <Dashboard
                  profile={currentUser}
                  transactions={scopedTransactions}
                  documents={scopedDocuments}
                  appointments={scopedAppointments}
                  inquiries={scopedClientInquiries}
                  selectedTaxYear={selectedTaxYear}
                  availableTaxYears={getAvailableTaxYears(currentUser.preferred_tax_year)}
                  periodFilter={dashboardPeriod}
                  customStart={dashboardCustomStart}
                  customEnd={dashboardCustomEnd}
                  onSelectTaxYear={setSelectedTaxYear}
                  onPeriodFilterChange={setDashboardPeriod}
                  onCustomStartChange={setDashboardCustomStart}
                  onCustomEndChange={setDashboardCustomEnd}
                  onNavigate={handleClientNavigate}
                  onSaveTransaction={handleSaveTransaction}
                />
              )}

              {isClient && activeNav === 'transactions' && (
                <Transactions
                  transactions={scopedTransactions}
                  documents={scopedDocuments}
                  initialFilters={txInitialFilters}
                  onSaveTransaction={handleSaveTransaction}
                  onDeleteTransaction={handleDeleteTransaction}
                />
              )}

              {isClient && activeNav === 'tax-center' && (
                <TaxCenter
                  mode={mode}
                  profile={currentUser}
                  transactions={scopedTransactions}
                  documents={scopedDocuments}
                  extractions={scopedExtractions}
                  selectedTaxYear={selectedTaxYear}
                  availableTaxYears={getAvailableTaxYears(currentUser.preferred_tax_year)}
                  onSelectTaxYear={setSelectedTaxYear}
                  setDocuments={setDocuments}
                  appendAudit={appendAudit}
                  pushToast={pushToast}
                  onNavigate={handleClientNavigate}
                />
              )}

              {isClient && activeNav === 'documents' && (
                <Documents
                  mode={mode}
                  currentUser={currentUser}
                  documents={scopedDocuments}
                  extractions={scopedExtractions}
                  transactions={scopedTransactions}
                  statementImports={statementImports}
                  bankStatementImportReady={bankStatementImportReady}
                  setDocuments={setDocuments}
                  setExtractions={setExtractions}
                  setTransactions={setTransactions}
                  onRefreshLiveWorkspace={refreshLiveWorkspace}
                  appendAudit={appendAudit}
                  pushToast={pushToast}
                  onRunExtraction={handleRunExtraction}
                  onConfirmExtraction={handleConfirmExtraction}
                  onNavigateToTransactions={() => handleClientNavigate('transactions')}
                />
              )}

              {isClient && activeNav === 'reports' && (
                <Reports
                  profile={currentUser}
                  transactions={scopedTransactions}
                  initialFilters={reportInitialFilters}
                />
              )}

              {isClient && activeNav === 'assistant' && (
                <Assistant
                  mode={mode}
                  currentUser={currentUser}
                  messages={scopedChatMessages}
                  initialPrompt={assistantInitialPrompt}
                  onConsumeInitialPrompt={() => setAssistantInitialPrompt(null)}
                  prefillPrompt={assistantPrefillPrompt}
                  onConsumePrefillPrompt={() => setAssistantPrefillPrompt(null)}
                  onSendMessage={handleSendChatMessage}
                  setChatMessages={setChatMessages}
                  pushToast={pushToast}
                />
              )}

              {isClient && activeNav === 'learn' && (
                <Learn
                  profile={currentUser}
                  transactions={scopedTransactions}
                  documents={scopedDocuments}
                  extractions={scopedExtractions}
                  selectedTaxYear={selectedTaxYear}
                  onAskPenny={(prefilledQuestion) =>
                    handleClientNavigate('assistant', {
                      prompt: prefilledQuestion,
                      prefill: true,
                    })
                  }
                />
              )}

              {isClient && activeNav === 'tax-team' && (
                <TaxTeam
                  mode={mode}
                  currentUser={currentUser}
                  assignedAdmin={assignedAdmin}
                  inquiries={scopedClientInquiries}
                  appointments={scopedAppointments}
                  allConfirmedAdminSlots={appointments.filter((a) => a.status !== 'Cancelled')}
                  initialTab={taxTeamTabState.tab}
                  tabResetKey={taxTeamTabState.nonce}
                  setClientInquiries={setClientInquiries}
                  setAppointments={setAppointments}
                  pushToast={pushToast}
                />
              )}

              {/* Superadmin Portal Views */}
              {isSuperadmin && activeNav === 'superadmin-clients' && (
                <SuperadminClients
                  profiles={profiles}
                  assignmentHistory={assignmentHistory}
                  onAssignClient={handleSuperadminAssignClient}
                  onSetUserRole={handleSuperadminSetUserRole}
                />
              )}

              {/* Administrator Portal Views */}
              {isAdmin && activeNav === 'admin-dashboard' && (
                <AdminDashboard
                  assignedClients={assignedClients}
                  transactions={scopedTransactions}
                  documents={scopedDocuments}
                  appointments={scopedAppointments}
                  inquiries={scopedClientInquiries}
                  auditLogs={auditLogs}
                  onNavigate={handleAdminNavigate}
                  onSelectClient={setSelectedAdminClientId}
                />
              )}

              {isAdmin && activeNav === 'admin-clients' && (
                <AdminClientsView
                  assignedClients={assignedClients}
                  selectedClientId={selectedAdminClientId}
                  onSelectClient={setSelectedAdminClientId}
                  transactions={scopedTransactions}
                  documents={scopedDocuments}
                  initialTxStatusFilter={adminNavFilters?.txStatus}
                  filterResetKey={adminNavFilters?.nonce}
                  onVerifyTransaction={handleVerifyTransaction}
                  onRequestMissingDocument={handleRequestMissingDocument}
                />
              )}

              {isAdmin && activeNav === 'admin-reviews' && (
                <AdminReviewsView
                  assignedClients={assignedClients}
                  documents={scopedDocuments}
                  extractions={scopedExtractions}
                  transactions={scopedTransactions}
                  statementImports={statementImports}
                  linkedDocumentIds={
                    new Set(
                      scopedTransactions
                        .map((t) => t.receipt_document_id)
                        .filter((id): id is string => Boolean(id)),
                    )
                  }
                  initialStatusFilter={adminNavFilters?.reviewStatus}
                  initialDocumentId={adminNavFilters?.documentId}
                  filterResetKey={adminNavFilters?.nonce}
                  onRunExtraction={handleRunExtraction}
                  onVerifyBankStatement={handleVerifyBankStatement}
                  onApproveExtraction={handleConfirmExtraction}
                />
              )}

              {isAdmin && activeNav === 'admin-appointments' && (
                <AdminAppointmentsView
                  assignedClients={assignedClients}
                  appointments={scopedAppointments}
                  initialStatusFilter={adminNavFilters?.appointmentStatus}
                  filterResetKey={adminNavFilters?.nonce}
                  onConfirmAppointment={handleAdminConfirmAppointment}
                  onRescheduleAppointment={handleAdminRescheduleAppointment}
                  onCancelAppointment={handleAdminCancelAppointment}
                />
              )}

              {isAdmin && activeNav === 'admin-inquiries' && (
                <AdminInquiriesView
                  assignedClients={assignedClients}
                  inquiries={scopedClientInquiries}
                  initialStatusFilter={adminNavFilters?.inquiryStatus}
                  initialInquiryId={adminNavFilters?.inquiryId}
                  filterResetKey={adminNavFilters?.nonce}
                  onAnswerInquiry={handleAnswerClientInquiry}
                />
              )}

              {isAdmin && activeNav === 'admin-audit' && (
                <AdminAuditView auditLogs={auditLogs} assignedClients={assignedClients} />
              )}

              {/* Shared Profile & Account Settings */}
              {activeNav === 'settings' && (
                <Settings
                  mode={mode}
                  profile={currentUser}
                  assignedAdmin={assignedAdmin}
                  notifications={scopedNotifications}
                  setCurrentUser={setCurrentUser}
                  setProfiles={setProfiles}
                  onMarkNotificationRead={handleMarkNotificationRead}
                  pushToast={pushToast}
                />
              )}
            </>
          )}
        </main>
      </div>

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  </TopBarProvider>
  );
}
