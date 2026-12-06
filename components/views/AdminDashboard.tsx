import React, { Suspense, useMemo, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { HelpCircle, LogOut } from 'lucide-react';
import Card from '../common/Card';
import Button from '../common/Button';
import LanguageToggle from '../common/LanguageToggle';
import BrandLogo from '../common/BrandLogo';
import { saveOrShareBlob } from '../../utils/nativeBridge';
import AdminGatewaysTab from './admin/AdminGatewaysTab';
import AdminCommercialTab from './admin/AdminCommercialTab';
import AdminAuditWebhooksTab from './admin/AdminAuditWebhooksTab';
import AdminLegalFrameworkTab from './admin/AdminLegalFrameworkTab';
import AdminCabinetsTab, {
  type AdminPlanFilter,
  type AdminStatusFilter,
} from './admin/AdminCabinetsTab';
import AdminOfflineQueueAndAnalytics, {
  type AdminQueueFilter,
} from './admin/AdminOfflineQueueAndAnalytics';
import AdminPaymentsLedgerCard from './admin/AdminPaymentsLedgerCard';
import AdminCreateCabinetModal from './admin/AdminCreateCabinetModal';
import AdminManageCabinetModal from './admin/AdminManageCabinetModal';
import {
  AdminRejectTransferModal,
  AdminVoidPaymentModal,
} from './admin/AdminConfirmationModals';
import {
  escapeCsvCell,
  getCasablancaMonthKey,
  getDaysRemaining,
  getMethodBadgeMeta,
} from './admin/adminBillingHelpers';
import { useAuth, getHomeRouteForRole } from '../../contexts/AuthContext';
import { useI18n } from '../../hooks/useI18n';
import {
  adminArchiveCabinet,
  adminRestoreCabinet,
  getAdminBillingConfig,
  getAllSyndicsForAdmin,
  getSubscriptionBankTransferRequests,
  getSubscriptionPayments,
  openAuthenticatedUpload,
  reviewSubscriptionBankTransfer,
  sendCabinetRenewalReminder,
  syncAllSharedStateFromServer,
  voidSubscriptionPayment,
} from '../../firebase/services';
import { generateSubscriptionInvoicePDF } from '../../services/pdfOnDemand';
import {
  PLANS,
  countActiveBuildings,
  getEffectiveSubscriptionStatus,
} from '../../utils/subscriptionPolicy';
import type {
  SubscriptionBankTransferRequest,
  SubscriptionPayment,
  SubscriptionPlan,
  SubscriptionStatus,
  Syndic,
} from '../../types';
import {
  BuildingsIcon,
  ResidentsIcon,
  FinancialsIcon,
  PlusIcon,
} from '../icons/IconComponents';

type AdminTab = 'cabinets' | 'reports' | 'billing' | 'commercial' | 'audit' | 'legal';

const AdminHelpDrawer = React.lazy(() => import('../help/HelpDrawer'));

const AdminDashboard: React.FC = () => {
  const { userProfile, logout } = useAuth();
  const { t, tr, language } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<AdminTab>('cabinets');
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [cabinetSearch, setCabinetSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<AdminStatusFilter>('all');
  const [planFilter, setPlanFilter] = useState<AdminPlanFilter>('all');
  const [paymentSearch, setPaymentSearch] = useState('');
  const [paymentMethodFilter, setPaymentMethodFilter] = useState<string>('all');
  const [includeVoidedPayments, setIncludeVoidedPayments] = useState(false);
  const [queueFilter, setQueueFilter] = useState<AdminQueueFilter>('all');

  const [selectedSyndic, setSelectedSyndic] = useState<Syndic | null>(null);
  const [archiveConfirmId, setArchiveConfirmId] = useState<string | null>(null);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  // Void Payment Modal State
  const [voidTarget, setVoidTarget] = useState<SubscriptionPayment | null>(null);
  const [voidError, setVoidError] = useState('');

  // Bank Transfer & Cash Requests Review State
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] =
    useState<SubscriptionBankTransferRequest | null>(null);
  const [requestActionMessage, setRequestActionMessage] = useState('');
  const [requestActionError, setRequestActionError] = useState('');

  // Dunning Reminder State
  const [busyReminderId, setBusyReminderId] = useState<string | null>(null);
  const [reminderFeedback, setReminderFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const {
    data: syndics = [],
    isFetching: isFetchingSyndics,
    refetch: refetchSyndics,
  } = useQuery({
    queryKey: ['syndics'],
    queryFn: getAllSyndicsForAdmin,
    staleTime: 1000,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchInterval: 15_000,
  });

  const {
    data: subscriptionPayments = [],
    isFetching: isFetchingPayments,
    refetch: refetchPayments,
  } = useQuery({
    queryKey: ['subscriptionPayments'],
    queryFn: getSubscriptionPayments,
    staleTime: 1000,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchInterval: 15_000,
  });

  const {
    data: transferRequests = [],
    isFetching: isFetchingRequests,
    refetch: refetchRequests,
  } = useQuery({
    queryKey: ['subscriptionBankRequests'],
    queryFn: () => getSubscriptionBankTransferRequests(),
    staleTime: 1000,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchInterval: 15_000,
  });

  const {
    data: adminBillingConfig,
    isFetching: isFetchingBillingConfig,
    refetch: refetchBillingConfig,
  } = useQuery({
    queryKey: ['adminBillingConfig'],
    queryFn: getAdminBillingConfig,
    staleTime: 10_000,
  });

  const graceDays = adminBillingConfig?.commercialPolicy?.gracePeriodDays ?? 0;

  const isFetching =
    isFetchingSyndics ||
    isFetchingPayments ||
    isFetchingRequests ||
    isFetchingBillingConfig;
  const refetchAll = async () => {
    await syncAllSharedStateFromServer(true).catch(() => {});
    await Promise.all([
      refetchSyndics(),
      refetchPayments(),
      refetchRequests(),
      refetchBillingConfig(),
    ]);
  };


  const archiveMutation = useMutation({
    mutationFn: adminArchiveCabinet,
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ['syndics'] });
      setArchiveConfirmId(null);
      if (selectedSyndic?.id === updated.id) {
        setSelectedSyndic((prev) =>
          prev ? { ...prev, archivedAt: updated.archivedAt } : null,
        );
      }
    },
  });

  const restoreMutation = useMutation({
    mutationFn: adminRestoreCabinet,
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ['syndics'] });
      setArchiveConfirmId(null);
      if (selectedSyndic?.id === updated.id) {
        setSelectedSyndic((prev) =>
          prev ? { ...prev, archivedAt: undefined } : null,
        );
      }
    },
  });


  const voidPaymentMutation = useMutation({
    mutationFn: ({ paymentId, reason }: { paymentId: string; reason: string }) =>
      voidSubscriptionPayment(paymentId, reason),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['subscriptionPayments'] }),
        queryClient.invalidateQueries({ queryKey: ['syndics'] }),
      ]);
      const refreshed = await refetchSyndics();
      const updatedCab = (refreshed.data || []).find(
        (s) => s.id === selectedSyndic?.id,
      );
      if (updatedCab) {
        setSelectedSyndic(updatedCab);
      }
      setVoidTarget(null);
      setVoidError('');
    },
    onError: (err: unknown) => {
      setVoidError(
        err instanceof Error
          ? err.message
          : tr("Impossible d'annuler le paiement.", 'تعذر إلغاء الدفع.'),
      );
    },
  });

  const activeSyndics = useMemo(
    () => syndics.filter((s) => !s.archivedAt),
    [syndics],
  );
  const archivedSyndics = useMemo(
    () => syndics.filter((s) => Boolean(s.archivedAt)),
    [syndics],
  );

  const syndicMap = useMemo(() => {
    const map = new Map<string, Syndic>();
    for (const s of syndics) map.set(s.id, s);
    return map;
  }, [syndics]);

  const totalBuildings = useMemo(
    () =>
      activeSyndics.reduce(
        (acc, s) => acc + countActiveBuildings(s.buildings),
        0,
      ),
    [activeSyndics],
  );

  const totalResidents = useMemo(
    () =>
      activeSyndics.reduce(
        (acc, s) =>
          acc +
          (s.buildings || []).reduce(
            (bAcc, b) => bAcc + (b.residents?.length || 0),
            0,
          ),
        0,
      ),
    [activeSyndics],
  );

  const statusBreakdown = useMemo(() => {
    const counts: Record<SubscriptionStatus | 'archived', number> = {
      active: 0,
      trialing: 0,
      expired: 0,
      cancelled: 0,
      archived: archivedSyndics.length,
    };
    for (const s of activeSyndics) {
      counts[getEffectiveSubscriptionStatus(s, Date.now(), graceDays)] += 1;
    }
    return counts;
  }, [activeSyndics, archivedSyndics.length, graceDays]);

  const totalMrr = useMemo(
    () =>
      activeSyndics.reduce(
        (acc, s) =>
          getEffectiveSubscriptionStatus(s, Date.now(), graceDays) === 'active'
            ? acc + (PLANS[s.subscriptionPlan]?.price || PLANS.professional.price)
            : acc,
        0,
      ),
    [activeSyndics, graceDays],
  );

  const activePayments = useMemo(
    () => subscriptionPayments.filter((p) => !p.voidedAt),
    [subscriptionPayments],
  );

  const currentMonthKey = getCasablancaMonthKey();

  const totalCollected = useMemo(
    () => activePayments.reduce((acc, p) => acc + Number(p.amount || 0), 0),
    [activePayments],
  );

  const collectedThisMonth = useMemo(
    () =>
      activePayments
        .filter((p) => String(p.createdAt || '').slice(0, 7) === currentMonthKey)
        .reduce((acc, p) => acc + Number(p.amount || 0), 0),
    [activePayments, currentMonthKey],
  );

  const expiringSoonSyndics = useMemo(
    () =>
      activeSyndics
        .filter((s) => {
          const eff = getEffectiveSubscriptionStatus(s, Date.now(), graceDays);
          if (eff !== 'active' && eff !== 'trialing') return false;
          const days = getDaysRemaining(s.subscriptionExpiry);
          return days !== null && days >= -graceDays && days <= 15;
        })
        .sort(
          (a, b) =>
            (getDaysRemaining(a.subscriptionExpiry) ?? 999) -
            (getDaysRemaining(b.subscriptionExpiry) ?? 999),
        ),
    [activeSyndics, graceDays],
  );

  const planSummary = useMemo(() => {
    const summary: Record<
      SubscriptionPlan,
      { cabinets: number; activeSubscribers: number; collected: number }
    > = {
      starter: { cabinets: 0, activeSubscribers: 0, collected: 0 },
      professional: { cabinets: 0, activeSubscribers: 0, collected: 0 },
      enterprise: { cabinets: 0, activeSubscribers: 0, collected: 0 },
    };
    for (const s of activeSyndics) {
      const entry = summary[s.subscriptionPlan];
      if (!entry) continue;
      entry.cabinets += 1;
      if (getEffectiveSubscriptionStatus(s, Date.now(), graceDays) === 'active') {
        entry.activeSubscribers += 1;
      }
    }
    for (const p of activePayments) {
      const entry = summary[p.plan];
      if (entry) entry.collected += Number(p.amount || 0);
    }
    return summary;
  }, [activeSyndics, activePayments, graceDays]);

  const revenueByGateway = useMemo(() => {
    const groups: Record<string, { label: string; count: number; total: number; color: string }> = {
      cmi: { label: 'CMI Maroc (3DS)', count: 0, total: 0, color: 'bg-teal-600' },
      paypal: { label: 'PayPal & Cartes Intl', count: 0, total: 0, color: 'bg-sky-600' },
      virement: { label: tr('Virement Bancaire', 'تحويل بنكي'), count: 0, total: 0, color: 'bg-emerald-600' },
      cash: { label: tr('Espèces & Agences', 'نقداً ووكالات'), count: 0, total: 0, color: 'bg-amber-500' },
      check: { label: tr('Chèque', 'شيك'), count: 0, total: 0, color: 'bg-purple-600' },
      manual: { label: tr('Manuel', 'يدوي'), count: 0, total: 0, color: 'bg-slate-500' },
    };
    for (const p of activePayments) {
      const m = p.method || 'manual';
      const bucket =
        m === 'cmi'
          ? 'cmi'
          : m === 'paypal' || m === 'card'
            ? 'paypal'
            : m === 'virement'
              ? 'virement'
              : m === 'cash' || m === 'wafacash' || m === 'cashplus' || m === 'baridcash'
                ? 'cash'
                : m === 'check'
                  ? 'check'
                  : 'manual';
      groups[bucket].count += 1;
      groups[bucket].total += Number(p.amount || 0);
    }
    return Object.entries(groups).map(([key, val]) => ({ key, ...val }));
  }, [activePayments, tr]);

  const monthlyRevenueTrend = useMemo(() => {
    const months: Array<{ key: string; label: string; total: number }> = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString(language === 'ar' ? 'ar-MA' : 'fr-MA', {
        month: 'short',
        year: '2-digit',
        timeZone: 'UTC',
      });
      months.push({ key, label, total: 0 });
    }
    const map = new Map(months.map((m) => [m.key, m]));
    for (const p of activePayments) {
      const mk = String(p.createdAt || '').slice(0, 7);
      const bucket = map.get(mk);
      if (bucket) bucket.total += Number(p.amount || 0);
    }
    const maxTotal = Math.max(1, ...months.map((m) => m.total));
    return months.map((m) => ({
      ...m,
      pct: Math.round((m.total / maxTotal) * 100),
    }));
  }, [activePayments, language]);

  const filteredSyndics = useMemo(() => {
    const query = cabinetSearch.trim().toLowerCase();
    return syndics.filter((s) => {
      const isArchived = Boolean(s.archivedAt);
      const effectiveStatus = getEffectiveSubscriptionStatus(s, Date.now(), graceDays);
      if (statusFilter === 'archived') {
        if (!isArchived) return false;
      } else if (statusFilter === 'all') {
        if (isArchived) return false;
      } else {
        if (isArchived || effectiveStatus !== statusFilter) return false;
      }
      if (planFilter !== 'all' && s.subscriptionPlan !== planFilter) {
        return false;
      }
      if (!query) return true;
      return [s.name, s.email, s.phone, s.city, s.ice, s.rc]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(query));
    });
  }, [syndics, cabinetSearch, statusFilter, planFilter, graceDays]);

  const filteredPayments = useMemo(() => {
    const query = paymentSearch.trim().toLowerCase();
    return subscriptionPayments.filter((p) => {
      if (!includeVoidedPayments && p.voidedAt) return false;
      if (paymentMethodFilter !== 'all') {
        const m = p.method || 'manual';
        if (paymentMethodFilter === 'cash_all') {
          if (!['cash', 'wafacash', 'cashplus', 'baridcash', 'check'].includes(m)) {
            return false;
          }
        } else if (m !== paymentMethodFilter) {
          return false;
        }
      }
      if (!query) return true;
      const cab = syndicMap.get(p.syndicId);
      return [
        p.reference,
        p.invoiceNumber,
        p.receiptNumber,
        p.promoCode,
        p.syndicName,
        p.syndicEmail,
        cab?.name,
        cab?.email,
        p.plan,
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(query));
    });
  }, [
    subscriptionPayments,
    includeVoidedPayments,
    paymentMethodFilter,
    paymentSearch,
    syndicMap,
  ]);

  const selectedSyndicPayments = useMemo(
    () =>
      selectedSyndic
        ? subscriptionPayments.filter((p) => p.syndicId === selectedSyndic.id)
        : [],
    [selectedSyndic, subscriptionPayments],
  );

  const pendingTransferRequests = useMemo(
    () => transferRequests.filter((r) => r.status === 'pending'),
    [transferRequests],
  );

  const filteredPendingRequests = useMemo(
    () =>
      pendingTransferRequests.filter((r) => {
        const type = r.requestType || 'virement';
        if (queueFilter === 'virement') return type === 'virement';
        if (queueFilter === 'cash') return type === 'cash' || type === 'check';
        return true;
      }),
    [pendingTransferRequests, queueFilter],
  );

  const reviewedTransferRequests = useMemo(
    () => transferRequests.filter((r) => r.status !== 'pending'),
    [transferRequests],
  );


  const handleOpenManage = (syndic: Syndic) => {
    setSelectedSyndic(syndic);
    setArchiveConfirmId(null);
  };

  const handleDownloadInvoice = async (payment: SubscriptionPayment) => {
    const cab = syndicMap.get(payment.syndicId) || selectedSyndic;
    await generateSubscriptionInvoicePDF(
      payment,
      cab,
      adminBillingConfig?.issuerProfile,
    );
  };

  const handleSendReminder = async (syndic: Syndic) => {
    setBusyReminderId(syndic.id);
    setReminderFeedback(null);
    try {
      const res = await sendCabinetRenewalReminder(syndic.id);
      setReminderFeedback({ ok: true, text: `${syndic.name} — ${res.message}` });
    } catch (err: unknown) {
      setReminderFeedback({
        ok: false,
        text:
          err instanceof Error
            ? err.message
            : tr('Impossible d’envoyer le rappel.', 'تعذر إرسال التذكير.'),
      });
    } finally {
      setBusyReminderId(null);
    }
  };

  const handlePreviewProof = async (proofUrl: string) => {
    setRequestActionError('');
    try {
      await openAuthenticatedUpload(proofUrl);
    } catch (err: unknown) {
      setRequestActionError(
        err instanceof Error
          ? err.message
          : tr(
              'Impossible d’ouvrir le justificatif.',
              'تعذر فتح وصل التحويل.',
            ),
      );
    }
  };

  const handleApproveTransferRequest = async (
    req: SubscriptionBankTransferRequest,
  ) => {
    setBusyRequestId(req.id);
    setRequestActionError('');
    setRequestActionMessage('');
    try {
      const res = await reviewSubscriptionBankTransfer({
        requestId: req.id,
        action: 'approve',
      });
      setRequestActionMessage(
        tr(
          `Paiement ${req.transferReference} validé (${res.payment?.invoiceNumber || ''}) — abonnement de ${req.syndicName} activé (+${req.months} mois).`,
          `تم تأكيد الدفع ${req.transferReference} وتفعيل اشتراك ${req.syndicName}.`,
        ),
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['subscriptionBankRequests'] }),
        queryClient.invalidateQueries({ queryKey: ['syndics'] }),
        queryClient.invalidateQueries({ queryKey: ['subscriptionPayments'] }),
      ]);
    } catch (err: unknown) {
      setRequestActionError(
        err instanceof Error
          ? err.message
          : tr(
              'Impossible de valider cette demande.',
              'تعذر تأكيد هذا الطلب.',
            ),
      );
    } finally {
      setBusyRequestId(null);
    }
  };


  const handleConfirmRejectTransfer = async (reason: string) => {
    if (!rejectTarget) return;
    setBusyRequestId(rejectTarget.id);
    setRequestActionError('');
    setRequestActionMessage('');
    try {
      await reviewSubscriptionBankTransfer({
        requestId: rejectTarget.id,
        action: 'reject',
        rejectionReason: reason,
      });
      setRequestActionMessage(
        tr(
          `Demande ${rejectTarget.transferReference} rejetée.`,
          `تم رفض الطلب ${rejectTarget.transferReference}.`,
        ),
      );
      setRejectTarget(null);
      await queryClient.invalidateQueries({
        queryKey: ['subscriptionBankRequests'],
      });
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleExportPaymentsCsv = () => {
    const headers = [
      'Date',
      'N° Facture',
      'N° Recu',
      'Cabinet',
      'Email',
      'Forfait',
      'Duree (mois)',
      'Mode',
      'Sous-total (MAD)',
      'Remise (MAD)',
      'Code Promo',
      'TVA (%)',
      'Montant TTC (MAD)',
      'Montant facture',
      'Devise',
      'Reference',
      'Echeance resultante',
      'Statut',
      'Motif annulation',
    ];
    const rows = filteredPayments.map((p) => {
      const cab = syndicMap.get(p.syndicId);
      const methodLabel = getMethodBadgeMeta(p.method, tr).label;
      return [
        p.createdAt ? new Date(p.createdAt).toLocaleDateString('fr-MA') : '',
        p.invoiceNumber || '',
        p.receiptNumber || '',
        p.syndicName || cab?.name || p.syndicId,
        p.syndicEmail || cab?.email || '',
        p.plan,
        p.months,
        methodLabel,
        p.subtotalMad ?? p.amount,
        p.discountMad ?? 0,
        p.promoCode || '',
        p.vatRate ?? 0,
        p.amount,
        p.chargedAmount ?? p.amount,
        p.currency || 'MAD',
        p.reference,
        p.subscriptionExpiry
          ? new Date(p.subscriptionExpiry).toLocaleDateString('fr-MA')
          : '',
        p.voidedAt ? 'Annulé' : 'Encaissé',
        p.voidReason || '',
      ]
        .map(escapeCsvCell)
        .join(';');
    });
    const csv = `\uFEFF${[headers.map(escapeCsvCell).join(';'), ...rows].join('\r\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const fileName = `syndicunion-saas-paiements-${new Date().toISOString().slice(0, 10)}.csv`;
    void saveOrShareBlob(blob, fileName, fileName);
  };


  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  if (userProfile && userProfile.role !== 'admin') {
    return <Navigate to={getHomeRouteForRole(userProfile.role)} replace />;
  }

  return (
    <div
      className="min-h-screen bg-[#f8f7f4]"
      dir={language === 'ar' ? 'rtl' : 'ltr'}
    >
      <nav className="bg-slate-900 text-white shadow-sm">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex justify-between h-16 items-center gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <BrandLogo variant="lockup" theme="dark" size="xs" suffix="Admin" />
              <span className="hidden sm:inline-flex px-2.5 py-0.5 bg-rose-600 text-xs font-bold rounded-full text-white whitespace-nowrap">
                {t('adminPortal.badge')}
              </span>
            </div>
            <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
              <span className="text-xs sm:text-sm text-slate-300 font-mono hidden md:inline">
                {userProfile?.email}
              </span>
              <button
                type="button"
                onClick={() => setIsHelpOpen(true)}
                aria-label={tr('Guide Admin', 'دليل الإدارة')}
                className="inline-flex items-center justify-center gap-1.5 px-2 sm:px-2.5 py-1.5 min-w-[36px] min-h-[36px] rounded-lg bg-slate-800 hover:bg-slate-700 text-teal-200 border border-slate-700 text-xs font-bold"
              >
                <HelpCircle className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">{tr('Guide', 'الدليل')}</span>
              </button>
              <LanguageToggle variant="dark" compactMobile />
              <button
                type="button"
                onClick={handleLogout}
                aria-label={t('header.logout')}
                className="inline-flex items-center justify-center gap-1.5 text-xs font-bold text-rose-400 hover:text-rose-200 hover:bg-slate-800 px-2 min-w-[36px] min-h-[36px] rounded-lg transition-colors whitespace-nowrap"
              >
                <LogOut className="w-4 h-4 shrink-0 sm:hidden" />
                <span className="hidden sm:inline">{t('header.logout')}</span>
              </button>
            </div>
          </div>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto py-8 px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              {t('adminPortal.title')}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {t('adminPortal.subtitle')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void refetchAll()}
              className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs transition-colors flex items-center gap-1.5"
            >
              <span>{isFetching ? '⟳' : '↻'}</span>
              <span>{tr('Actualiser', 'تحديث')}</span>
            </button>
            <Button
              onClick={() => setIsCreateModalOpen(true)}
              leftIcon={<PlusIcon />}
              className="bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs"
            >
              {tr('Nouveau Cabinet Syndic', 'إضافة مكتب سنديك جديد')}
            </Button>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <Card className="p-5 border border-slate-200 flex items-center gap-4">
            <div className="p-3 rounded-xl bg-teal-700 text-white">
              <ResidentsIcon />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase text-slate-500">
                {t('adminPortal.activeCabinets')}
              </p>
              <p className="text-2xl font-bold font-mono text-slate-900">
                {activeSyndics.length}
              </p>
              <p className="text-[11px] text-slate-500">
                {statusBreakdown.active} {tr('actifs', 'نشط')} ·{' '}
                {statusBreakdown.trialing} {tr('essai', 'تجريبي')}
              </p>
            </div>
          </Card>

          <Card className="p-5 border border-slate-200 flex items-center gap-4">
            <div className="p-3 rounded-xl bg-indigo-600 text-white">
              <BuildingsIcon />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase text-slate-500">
                {t('adminPortal.managedBuildings')}
              </p>
              <p className="text-2xl font-bold font-mono text-slate-900">
                {totalBuildings}
              </p>
            </div>
          </Card>

          <Card className="p-5 border border-slate-200 flex items-center gap-4">
            <div className="p-3 rounded-xl bg-emerald-600 text-white">
              <ResidentsIcon />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase text-slate-500">
                {t('adminPortal.connectedResidents')}
              </p>
              <p className="text-2xl font-bold font-mono text-slate-900">
                {totalResidents}
              </p>
            </div>
          </Card>

          <Card className="p-5 border border-slate-200 flex items-center gap-4">
            <div className="p-3 rounded-xl bg-amber-500 text-white">
              <FinancialsIcon />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase text-slate-500">
                {t('adminPortal.estimatedMrr')}
              </p>
              <p className="text-2xl font-bold font-mono text-slate-900">
                {totalMrr.toLocaleString('fr-MA')} MAD
              </p>
              <p className="text-[11px] text-slate-500 font-mono">
                ARR {(totalMrr * 12).toLocaleString('fr-MA')} MAD
              </p>
            </div>
          </Card>

          <Card className="p-5 border border-slate-200 flex items-center gap-4">
            <div className="p-3 rounded-xl bg-slate-800 text-white">
              <FinancialsIcon />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase text-slate-500">
                {tr('Revenus Encaissés', 'المداخيل المحصلة')}
              </p>
              <p className="text-2xl font-bold font-mono text-slate-900">
                {totalCollected.toLocaleString('fr-MA')} MAD
              </p>
              <p className="text-[11px] text-emerald-700 font-semibold">
                {collectedThisMonth.toLocaleString('fr-MA')} MAD{' '}
                {tr('ce mois', 'هذا الشهر')}
              </p>
            </div>
          </Card>
        </div>

        {pendingTransferRequests.length > 0 && activeTab !== 'reports' && (
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs">
            <div className="font-semibold">
              {tr(
                `${pendingTransferRequests.length} demande(s) de paiement (Virement / Espèces / Chèque) en attente de validation`,
                `${pendingTransferRequests.length} طلب(ات) دفع (تحويل / نقد / شيك) في انتظار التحقق`,
              )}
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('reports')}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold transition-colors"
            >
              {tr('Examiner maintenant →', 'مراجعة الآن ←')}
            </button>
          </div>
        )}

        {/* Navigation Tabs */}
        <div
          className="flex flex-wrap items-center gap-2 border-b border-slate-200"
          role="tablist"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'cabinets'}
            onClick={() => setActiveTab('cabinets')}
            className={`px-4 py-2.5 text-xs sm:text-sm font-bold rounded-t-xl border-b-2 transition-colors ${
              activeTab === 'cabinets'
                ? 'border-teal-700 text-teal-800 bg-white'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {tr('Cabinets & Abonnements', 'المكاتب والاشتراكات')} (
            {activeSyndics.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'reports'}
            onClick={() => setActiveTab('reports')}
            className={`px-4 py-2.5 text-xs sm:text-sm font-bold rounded-t-xl border-b-2 transition-colors inline-flex items-center gap-2 ${
              activeTab === 'reports'
                ? 'border-teal-700 text-teal-800 bg-white'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <span>
              {tr('Paiements & Rapports SaaS', 'المدفوعات وتقارير المنصة')} (
              {activePayments.length})
            </span>
            {pendingTransferRequests.length > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500 text-white">
                {pendingTransferRequests.length}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'billing'}
            onClick={() => setActiveTab('billing')}
            className={`px-4 py-2.5 text-xs sm:text-sm font-bold rounded-t-xl border-b-2 transition-colors inline-flex items-center gap-2 ${
              activeTab === 'billing'
                ? 'border-teal-700 text-teal-800 bg-white'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <span>
              {tr('Passerelles & Paiements', 'بوابات الدفع')}
            </span>
            {(adminBillingConfig?.readinessWarnings?.length || 0) > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900">
                {adminBillingConfig?.readinessWarnings?.length}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'commercial'}
            onClick={() => setActiveTab('commercial')}
            className={`px-4 py-2.5 text-xs sm:text-sm font-bold rounded-t-xl border-b-2 transition-colors ${
              activeTab === 'commercial'
                ? 'border-teal-700 text-teal-800 bg-white'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {tr('Facturation & Offres', 'الفوترة والعروض')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'audit'}
            onClick={() => setActiveTab('audit')}
            className={`px-4 py-2.5 text-xs sm:text-sm font-bold rounded-t-xl border-b-2 transition-colors ${
              activeTab === 'audit'
                ? 'border-teal-700 text-teal-800 bg-white'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {tr('Audit & Webhooks', 'التدقيق و Webhooks')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'legal'}
            onClick={() => setActiveTab('legal')}
            className={`px-4 py-2.5 text-xs sm:text-sm font-bold rounded-t-xl border-b-2 transition-colors ${
              activeTab === 'legal'
                ? 'border-teal-700 text-teal-800 bg-white'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {tr('Cadre Légal', 'الإطار القانوني')}
          </button>
        </div>


        {activeTab === 'cabinets' && (
          <AdminCabinetsTab
            syndics={syndics}
            activeSyndics={activeSyndics}
            filteredSyndics={filteredSyndics}
            statusBreakdown={statusBreakdown}
            graceDays={graceDays}
            cabinetSearch={cabinetSearch}
            statusFilter={statusFilter}
            planFilter={planFilter}
            archiveConfirmId={archiveConfirmId}
            archivePending={archiveMutation.isPending}
            restorePending={restoreMutation.isPending}
            onChangeSearch={setCabinetSearch}
            onChangeStatusFilter={setStatusFilter}
            onChangePlanFilter={setPlanFilter}
            onOpenManage={handleOpenManage}
            onSetArchiveConfirmId={setArchiveConfirmId}
            onArchive={(id) => archiveMutation.mutateAsync(id)}
            onRestore={(id) => restoreMutation.mutateAsync(id)}
          />
        )}

        {activeTab === 'reports' && (
          <div className="space-y-6">
            <AdminOfflineQueueAndAnalytics
              queueFilter={queueFilter}
              filteredPendingRequests={filteredPendingRequests}
              reviewedTransferRequests={reviewedTransferRequests}
              busyRequestId={busyRequestId}
              requestActionError={requestActionError}
              requestActionMessage={requestActionMessage}
              revenueByGateway={revenueByGateway}
              totalCollected={totalCollected}
              monthlyRevenueTrend={monthlyRevenueTrend}
              statusBreakdown={statusBreakdown}
              planSummary={planSummary}
              expiringSoonSyndics={expiringSoonSyndics}
              busyReminderId={busyReminderId}
              reminderFeedback={reminderFeedback}
              onChangeQueueFilter={setQueueFilter}
              onPreviewProof={handlePreviewProof}
              onApproveTransferRequest={handleApproveTransferRequest}
              onOpenReject={setRejectTarget}
              onSendReminder={handleSendReminder}
              onOpenManage={handleOpenManage}
            />

            <AdminPaymentsLedgerCard
              filteredPayments={filteredPayments}
              syndicMap={syndicMap}
              paymentMethodFilter={paymentMethodFilter}
              paymentSearch={paymentSearch}
              includeVoidedPayments={includeVoidedPayments}
              onChangeMethodFilter={setPaymentMethodFilter}
              onChangeSearch={setPaymentSearch}
              onChangeIncludeVoided={setIncludeVoidedPayments}
              onExportCsv={handleExportPaymentsCsv}
              onDownloadInvoice={handleDownloadInvoice}
              onPreviewProof={handlePreviewProof}
              onOpenManage={handleOpenManage}
              onOpenVoid={(p) => {
                setVoidError('');
                setVoidTarget(p);
              }}
            />
          </div>
        )}

        {activeTab === 'billing' && (
          <AdminGatewaysTab adminBillingConfig={adminBillingConfig} />
        )}

        {activeTab === 'commercial' && (
          <AdminCommercialTab adminBillingConfig={adminBillingConfig} />
        )}

        {activeTab === 'audit' && <AdminAuditWebhooksTab />}

        {activeTab === 'legal' && <AdminLegalFrameworkTab />}
      </main>


      <AdminCreateCabinetModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
      />

      {selectedSyndic && (
        <AdminManageCabinetModal
          key={selectedSyndic.id}
          syndic={selectedSyndic}
          selectedSyndicPayments={selectedSyndicPayments}
          adminBillingConfig={adminBillingConfig}
          archivePending={archiveMutation.isPending}
          restorePending={restoreMutation.isPending}
          onArchive={(id) => archiveMutation.mutateAsync(id)}
          onRestore={(id) => restoreMutation.mutateAsync(id)}
          onUpdateSyndicState={setSelectedSyndic}
          onDownloadInvoice={handleDownloadInvoice}
          onPreviewProof={handlePreviewProof}
          onOpenVoid={(p) => {
            setVoidError('');
            setVoidTarget(p);
          }}
          onClose={() => setSelectedSyndic(null)}
        />
      )}

      {voidTarget && (
        <AdminVoidPaymentModal
          key={voidTarget.id}
          voidTarget={voidTarget}
          isPending={voidPaymentMutation.isPending}
          voidError={voidError}
          onSetError={setVoidError}
          onConfirmVoid={(paymentId, reason) =>
            voidPaymentMutation.mutateAsync({ paymentId, reason })
          }
          onClose={() => setVoidTarget(null)}
        />
      )}

      {rejectTarget && (
        <AdminRejectTransferModal
          key={rejectTarget.id}
          rejectTarget={rejectTarget}
          busyRequestId={busyRequestId}
          onConfirmReject={handleConfirmRejectTransfer}
          onClose={() => setRejectTarget(null)}
        />
      )}
      {isHelpOpen && (
        <Suspense fallback={null}>
          <AdminHelpDrawer
            isOpen={isHelpOpen}
            onClose={() => setIsHelpOpen(false)}
            role="admin"
            contextKey={activeTab}
            onOpenFullCenter={(articleId) =>
              navigate(
                articleId
                  ? `/guide?role=admin&article=${encodeURIComponent(articleId)}`
                  : '/guide?role=admin',
              )
            }
          />
        </Suspense>
      )}
    </div>
  );
};

export default AdminDashboard;
