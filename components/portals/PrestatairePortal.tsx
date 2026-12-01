import Form from '../../components/common/Form';

import React, { Suspense, useState } from 'react';
import { AlertTriangle, Clock, AlertCircle, Info, HelpCircle } from 'lucide-react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth, getHomeRouteForRole } from '../../contexts/AuthContext';

import { useBuilding } from '../../contexts/BuildingContext';
import { useI18n } from '../../hooks/useI18n';

import LanguageToggle from '../../components/common/LanguageToggle';

import Card from '../../components/common/Card';
import Button from '../../components/common/Button';
import BrandLogo from '../../components/common/BrandLogo';
import { getMaintenanceRequestsForBuilding, updateMaintenanceRequest } from '../../firebase/services';

const HelpDrawer = React.lazy(() => import('../help/HelpDrawer'));

const PrestatairePortal: React.FC = () => {
  const { userProfile, logout } = useAuth();
  const { selectedBuilding } = useBuilding();
  const { t, tr, language } = useI18n();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const buildingId = userProfile?.buildingId || selectedBuilding?.id || '';

  const [activeTicketId, setActiveTicketId] = useState<string | null>(null);
  const [techNote, setTechNote] = useState('');
  const [nextStatus, setNextStatus] = useState<'in_progress' | 'completed'>('in_progress');
  const [proposedCost, setProposedCost] = useState('');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [stepPhotos, setStepPhotos] = useState<string[]>([]);
  const [isHelpOpen, setIsHelpOpen] = useState(false);

  const compressProviderPhoto = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = (ev) => {
        const img = new Image();
        img.src = ev.target?.result as string;
        img.onload = () => {
          const maxDim = 1100;
          let w = img.width;
          let h = img.height;
          if (w > maxDim || h > maxDim) {
            if (w >= h) {
              h = Math.round((h * maxDim) / w);
              w = maxDim;
            } else {
              w = Math.round((w * maxDim) / h);
              h = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) return resolve(ev.target?.result as string);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', 0.8));
        };
        img.onerror = (err) => reject(err);
      };
      reader.onerror = (err) => reject(err);
    });

  const { data: rawRequests = [] } = useQuery({
    queryKey: ['maintenance', buildingId, userProfile?.uid],
    queryFn: () =>
      buildingId ? getMaintenanceRequestsForBuilding(buildingId) : Promise.resolve([]),
    enabled: Boolean(buildingId),
  });

  const requests = React.useMemo(() => {
    if (!userProfile) return [];
    const effectivePrestId =
      userProfile.prestataireId || userProfile.uid.replace(/^(user-prest-|prov-)/, '');
    const effectiveCategory =
      userProfile.prestataireCategory || userProfile.providerCategory;
    return rawRequests.filter(
      (r) =>
        (effectivePrestId &&
          (r.prestataireId === effectivePrestId || r.assignedTo === effectivePrestId)) ||
        (userProfile.displayName && r.assignedTo === userProfile.displayName) ||
        (!r.prestataireId &&
          !r.assignedTo &&
          effectiveCategory &&
          r.category === effectiveCategory)
    );
  }, [rawRequests, userProfile]);

  const categoryLabels: Record<string, string> = {
    plumbing: tr('Plomberie', 'السباكة'),
    electrical: tr('Électricité', 'الكهرباء'),
    elevator: tr('Ascenseur', 'المصعد'),
    common_area: tr('Parties Communes', 'الأجزاء المشتركة'),
    cleaning: tr('Nettoyage', 'النظافة'),
    security: tr('Sécurité', 'الحراسة والأمن'),
    other: tr('Autre', 'أخرى'),
  };

  const renderPriorityBadge = (priority?: string) => {
    switch (priority) {
      case 'emergency':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-200">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{tr('Urgence', 'طوارئ')}</span>
          </span>
        );
      case 'high':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
            <Clock className="w-3.5 h-3.5 shrink-0" />
            <span>{tr('Haute', 'عالية')}</span>
          </span>
        );
      case 'low':
        return (
          <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
            <Info className="w-3.5 h-3.5 shrink-0" />
            <span>{tr('Basse', 'منخفضة')}</span>
          </span>
        );
      case 'medium':
      default:
        return (
          <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800 border border-blue-200">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{tr('Moyenne', 'متوسطة')}</span>
          </span>
        );
    }
  };

  const updateMutation = useMutation({
    mutationFn: (payload: {
      requestId: string;
      status: 'in_progress' | 'completed';
      note: string;
      providerProposedCost?: number;
      providerInvoiceRef?: string;
      stepPhotos?: string[];
    }) =>
      updateMaintenanceRequest(
        payload.requestId,
        {
          status: payload.status,
          ...(payload.providerProposedCost !== undefined
            ? { providerProposedCost: payload.providerProposedCost }
            : {}),
          ...(payload.providerInvoiceRef
            ? { providerInvoiceRef: payload.providerInvoiceRef }
            : {}),
        },
        {
          title:
            payload.status === 'completed'
              ? tr('Intervention clôturée par le prestataire', 'تم إغلاق التدخل من طرف المزود')
              : tr('Compte-rendu technique du prestataire', 'تقرير تقني من المزود'),
          note: payload.note,
          updatedBy: userProfile?.displayName || tr('Prestataire Agréé', 'مقدم خدمة معتمد'),
          updatedByRole: 'provider',
          ...(payload.stepPhotos && payload.stepPhotos.length > 0
            ? { stepPhotos: payload.stepPhotos }
            : {}),
        }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['maintenance', buildingId] });
      setActiveTicketId(null);
      setTechNote('');
      setProposedCost('');
      setInvoiceRef('');
      setStepPhotos([]);
    },
  });

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  if (userProfile && userProfile.role !== 'provider') {
    return <Navigate to={getHomeRouteForRole(userProfile.role)} replace />;
  }

  return (
    <div className="min-h-screen bg-[#f8f7f4]" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <header className="bg-slate-900 text-white px-4 sm:px-6 py-4 flex flex-wrap justify-between items-center gap-3 sm:gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <BrandLogo variant="lockup" theme="dark" size="xs" />
            <span className="text-[11px] uppercase tracking-wider font-bold px-2.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/30">
              {t('providerPortal.badge')}
            </span>
          </div>
          <h1 className="text-lg sm:text-xl font-bold truncate">
            {userProfile?.displayName || tr('Artisan Partenaire', 'حرفي شريك')}
          </h1>
          <p className="text-xs text-slate-400 truncate">
            {t('providerPortal.subtitle')} •{' '}
            {selectedBuilding?.name || userProfile?.buildingName || tr('Copropriété assignée', 'الإقامة المعينة')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <span className="text-xs text-slate-300 font-mono hidden md:inline">
            {userProfile?.email}
          </span>
          <button
            type="button"
            onClick={() => setIsHelpOpen(true)}
            aria-label={tr('Guide Prestataire', 'دليل مقدم الخدمة')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[36px] rounded-lg bg-slate-800 hover:bg-slate-700 text-teal-200 border border-slate-700 text-xs font-bold"
          >
            <HelpCircle className="w-4 h-4 shrink-0" />
            <span>{tr('Aide', 'مساعدة')}</span>
          </button>
          <LanguageToggle variant="dark" compactMobile />
          <Button variant="secondary" onClick={handleLogout} className="min-h-[36px] text-xs sm:text-sm">
            {t('header.logout')}
          </Button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto p-4 sm:p-6 space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card>
            <p className="text-xs font-semibold uppercase text-slate-400">{t('providerPortal.activeOrders')}</p>
            <p className="text-3xl font-extrabold text-slate-900 mt-1">
              {requests.filter((r) => r.status !== 'completed').length}
            </p>
          </Card>
          <Card>
            <p className="text-xs font-semibold uppercase text-slate-400">{t('providerPortal.completedOrders')}</p>
            <p className="text-3xl font-extrabold text-emerald-600 mt-1">
              {requests.filter((r) => r.status === 'completed').length}
            </p>
          </Card>
          <Card>
            <p className="text-xs font-semibold uppercase text-slate-400">
              {tr('En attente de validation syndic', 'في انتظار مصادقة السنديك')}
            </p>
            <p className="text-3xl font-extrabold text-indigo-600 mt-1">
              {requests.filter((r) => Boolean(r.completionPending)).length}
            </p>
          </Card>
        </div>

        <Card>
          <h2 className="text-lg font-bold text-slate-900 mb-4">
            {t('providerPortal.ordersTitle')}
          </h2>
          <div className="space-y-4">
            {requests.map((req) => (
              <div
                key={req.id}
                className="p-4 rounded-xl border border-slate-200 bg-white flex flex-col md:flex-row justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold uppercase px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700">
                      {categoryLabels[req.category] || req.category}
                    </span>
                    <span
                      className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                        req.status === 'completed'
                          ? 'bg-emerald-100 text-emerald-800'
                          : req.completionPending
                          ? 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                          : req.status === 'in_progress'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {req.status === 'completed'
                        ? t('providerPortal.statusCompleted')
                        : req.completionPending
                        ? tr('En attente de validation', 'في انتظار التأكيد')
                        : req.status === 'in_progress'
                        ? t('providerPortal.statusInProgress')
                        : t('providerPortal.statusPending')}
                    </span>
                    {renderPriorityBadge(req.priority)}
                    {req.location && (
                      <span className="text-xs text-slate-500">📍 {req.location}</span>
                    )}
                  </div>
                  <p className="text-sm font-bold text-slate-900">{req.description}</p>
                  {req.syndicNotes && (
                    <p className="text-xs text-slate-600 bg-slate-50 p-2 rounded-lg border border-slate-100">
                      <strong>{t('providerPortal.syndicNote')}</strong> {req.syndicNotes}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2 self-start md:self-center shrink-0">
                  {req.status !== 'completed' && (
                    <Button
                      onClick={() => {
                        setActiveTicketId(req.id);
                        setNextStatus(req.status === 'pending' ? 'in_progress' : 'completed');
                        setProposedCost(
                          req.providerProposedCost !== undefined
                            ? String(req.providerProposedCost)
                            : '',
                        );
                        setInvoiceRef(req.providerInvoiceRef || '');
                        setStepPhotos([]);
                      }}
                    >
                      {t('providerPortal.updateBtn')}
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>

        {activeTicketId && (
          <Card className="border-2 border-teal-500">
            <h3 className="text-base font-bold text-slate-900 mb-3">
              {t('providerPortal.reportTitle')} (#{activeTicketId})
            </h3>
            <Form className="space-y-3" onSubmit={async () => {
              if (!techNote.trim()) throw new Error(tr('Rédigez le compte-rendu avant de l’envoyer.', 'اكتب التقرير قبل إرساله.'));
              const parsedCost =
                proposedCost.trim() !== '' && Number.isFinite(Number(proposedCost)) && Number(proposedCost) >= 0
                  ? Number(proposedCost)
                  : undefined;
              await updateMutation.mutateAsync({
                requestId: activeTicketId,
                status: nextStatus,
                note: techNote.trim(),
                providerProposedCost: parsedCost,
                providerInvoiceRef: invoiceRef.trim() || undefined,
                stepPhotos,
              });
            }}>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {t('providerPortal.newStateLabel')}
                </label>
                <select
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value as 'in_progress' | 'completed')}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                >
                  <option value="in_progress">{t('providerPortal.stateInProgress')}</option>
                  <option value="completed">{t('providerPortal.stateCompleted')}</option>
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {tr('Montant Devis / Facture TTC (MAD)', 'مبلغ المقايسة / الفاتورة (درهم)')}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={proposedCost}
                    onChange={(e) => setProposedCost(e.target.value)}
                    placeholder="Ex: 850"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {tr('Référence Facture / Bon (optionnel)', 'مرجع الفاتورة / وصل التدخل')}
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={invoiceRef}
                    onChange={(e) => setInvoiceRef(e.target.value)}
                    placeholder="Ex: FAC-2026-104"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {t('providerPortal.techNoteLabel')}
                </label>
                <textarea
                  rows={3}
                  required
                  maxLength={3000}
                  value={techNote}
                  onChange={(e) => setTechNote(e.target.value)}
                  placeholder={t('providerPortal.techNotePlaceholder')}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-700">
                  {tr("Photos d'intervention / Bon signé (optionnel)", 'صور التدخل / الوصل الموقع (اختياري)')}
                </label>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={async (e) => {
                    const files = Array.from(e.target.files || []).slice(0, 4);
                    if (!files.length) return;
                    const compressed = await Promise.all(files.map(compressProviderPhoto));
                    setStepPhotos((prev) => [...prev, ...compressed].slice(0, 5));
                    e.target.value = '';
                  }}
                  className="block w-full text-xs text-slate-600"
                />
                {stepPhotos.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {stepPhotos.map((src, idx) => (
                      <div key={idx} className="relative w-16 h-16 rounded-lg overflow-hidden border border-slate-200">
                        <img src={src} alt="" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setStepPhotos((prev) => prev.filter((_, i) => i !== idx))}
                          className="absolute top-0.5 right-0.5 bg-slate-900/70 text-white text-[10px] rounded-full w-4 h-4 flex items-center justify-center"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="secondary" onClick={() => setActiveTicketId(null)}>
                  {t('providerPortal.cancelBtn')}
                </Button>
                <Button
                  type="submit" disabled={updateMutation.isPending}
                >
                  {t('providerPortal.submitReportBtn')}
                </Button>
              </div>
            </Form>
          </Card>
        )}
        <footer className="pt-4 pb-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-slate-500 border-t border-slate-200">
          <button
            type="button"
            onClick={() => navigate('/privacy')}
            className="hover:text-teal-700 underline"
          >
            {tr('Confidentialité', 'سياسة الخصوصية')}
          </button>
          <button
            type="button"
            onClick={() => navigate('/terms')}
            className="hover:text-teal-700 underline"
          >
            {tr('Conditions (CGU)', 'شروط الاستخدام')}
          </button>
          <button
            type="button"
            onClick={() => navigate('/account-deletion')}
            className="hover:text-rose-700 underline"
          >
            {tr('Supprimer mon compte', 'حذف حسابي')}
          </button>
        </footer>
      </main>
      {isHelpOpen && (
        <Suspense fallback={null}>
          <HelpDrawer
            isOpen={isHelpOpen}
            onClose={() => setIsHelpOpen(false)}
            role="provider"
            contextKey="interventions"
            onOpenFullCenter={(articleId) =>
              navigate(
                articleId
                  ? `/guide?role=provider&article=${encodeURIComponent(articleId)}`
                  : '/guide?role=provider',
              )
            }
          />
        </Suspense>
      )}
    </div>
  );
};

// Wrapper to handle Syndic data fetching and Context population (Audit Item 22: No cross-tenant fallback)

export default PrestatairePortal;
