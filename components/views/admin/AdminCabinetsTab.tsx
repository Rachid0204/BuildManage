import React from 'react';
import Card from '../../common/Card';
import { TrashIcon } from '../../icons/IconComponents';
import { useI18n } from '../../../hooks/useI18n';
import {
  PLANS,
  PLAN_CATALOG,
  countActiveBuildings,
  getEffectiveSubscriptionStatus,
  getGraceDaysRemaining,
  isInGracePeriod,
} from '../../../utils/subscriptionPolicy';
import { getDaysRemaining, parseExpiryMs } from './adminBillingHelpers';
import type { SubscriptionPlan, SubscriptionStatus, Syndic } from '../../../types';

export type AdminStatusFilter = 'all' | SubscriptionStatus | 'archived';
export type AdminPlanFilter = 'all' | SubscriptionPlan;

type StatusFilter = AdminStatusFilter;
type PlanFilter = AdminPlanFilter;

interface AdminCabinetsTabProps {
  syndics: Syndic[];
  activeSyndics: Syndic[];
  filteredSyndics: Syndic[];
  statusBreakdown: Record<SubscriptionStatus | 'archived', number>;
  graceDays: number;
  cabinetSearch: string;
  statusFilter: AdminStatusFilter;
  planFilter: AdminPlanFilter;
  archiveConfirmId: string | null;
  archivePending: boolean;
  restorePending: boolean;
  onChangeSearch: (v: string) => void;
  onChangeStatusFilter: (v: AdminStatusFilter) => void;
  onChangePlanFilter: (v: AdminPlanFilter) => void;
  onOpenManage: (syndic: Syndic) => void;
  onSetArchiveConfirmId: (id: string | null) => void;
  onArchive: (id: string) => Promise<unknown>;
  onRestore: (id: string) => Promise<unknown>;
}

/** Super-Admin Cabinets & Subscriptions directory (filters, mobile cards, desktop table, archive/restore). */
const AdminCabinetsTab: React.FC<AdminCabinetsTabProps> = ({
  syndics,
  activeSyndics,
  filteredSyndics,
  statusBreakdown,
  graceDays,
  cabinetSearch,
  statusFilter,
  planFilter,
  archiveConfirmId,
  archivePending,
  restorePending,
  onChangeSearch: setCabinetSearch,
  onChangeStatusFilter: setStatusFilter,
  onChangePlanFilter: setPlanFilter,
  onOpenManage: handleOpenManage,
  onSetArchiveConfirmId: setArchiveConfirmId,
  onArchive,
  onRestore,
}) => {
  const { t, tr, language } = useI18n();
  const archiveMutation = { isPending: archivePending, mutateAsync: onArchive };
  const restoreMutation = { isPending: restorePending, mutateAsync: onRestore };

  const renderStatusBadge = (syndic: Syndic) => {
    if (syndic.archivedAt) {
      return (
        <span className="px-2.5 py-0.5 inline-flex text-xs font-bold rounded-full bg-zinc-200 text-zinc-700">
          {tr('Archivé', 'مؤرشف')}
        </span>
      );
    }
    if (isInGracePeriod(syndic, graceDays)) {
      const left = getGraceDaysRemaining(syndic, graceDays);
      return (
        <span className="px-2.5 py-0.5 inline-flex text-xs font-bold rounded-full bg-amber-100 text-amber-900">
          {tr(`Grâce (${left}j)`, `مهلة (${left}ي)`)}
        </span>
      );
    }
    const effectiveStatus = getEffectiveSubscriptionStatus(
      syndic,
      Date.now(),
      graceDays,
    );
    const badgeClass =
      effectiveStatus === 'active'
        ? 'bg-emerald-100 text-emerald-800'
        : effectiveStatus === 'trialing'
          ? 'bg-sky-100 text-sky-800'
          : effectiveStatus === 'cancelled'
            ? 'bg-slate-200 text-slate-700'
            : 'bg-rose-100 text-rose-800';
    const label =
      effectiveStatus === 'active'
        ? tr('Actif', 'نشط')
        : effectiveStatus === 'trialing'
          ? tr('Essai', 'تجريبي')
          : effectiveStatus === 'cancelled'
            ? tr('Suspendu', 'معلق')
            : tr('Expiré', 'منتهي الصلاحية');

    return (
      <span
        className={`px-2.5 py-0.5 inline-flex text-xs font-bold rounded-full ${badgeClass}`}
      >
        {label}
      </span>
    );
  };

  return (
    <Card className="p-5 border border-slate-200 space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            {t('adminPortal.tableTitle')} ({filteredSyndics.length})
          </h2>
          <p className="text-xs text-slate-500">
            {tr(
              'Synchronisation temps réel des cabinets inscrits via la page Tarifs ou créés par l’administrateur',
              'مزامنة فورية لمكاتب السنديك المسجلة عبر صفحة الباقات أو المنشأة من طرف المدير',
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="search"
            value={cabinetSearch}
            onChange={(e) => setCabinetSearch(e.target.value)}
            placeholder={tr(
              'Rechercher cabinet, email, ville, ICE...',
              'بحث عن مكتب، بريد، مدينة...',
            )}
            className="px-3 py-2 rounded-lg border border-slate-300 bg-white w-56"
          />
          <select
            aria-label={tr('Filtrer par statut', 'تصفية حسب الحالة')}
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as StatusFilter)
            }
            className="px-3 py-2 rounded-lg border border-slate-300 bg-white font-semibold"
          >
            <option value="all">
              {tr('Actifs & courants', 'المكاتب الحالية')} (
              {activeSyndics.length})
            </option>
            <option value="active">
              {tr('Abonnés actifs', 'نشط')} ({statusBreakdown.active})
            </option>
            <option value="trialing">
              {tr('En essai', 'فترة تجريبية')} ({statusBreakdown.trialing})
            </option>
            <option value="expired">
              {tr('Expirés', 'منتهي الصلاحية')} ({statusBreakdown.expired})
            </option>
            <option value="cancelled">
              {tr('Suspendus', 'معلق')} ({statusBreakdown.cancelled})
            </option>
            <option value="archived">
              {tr('Archivés', 'مؤرشف')} ({statusBreakdown.archived})
            </option>
          </select>
          <select
            aria-label={tr('Filtrer par forfait', 'تصفية حسب الباقة')}
            value={planFilter}
            onChange={(e) => setPlanFilter(e.target.value as PlanFilter)}
            className="px-3 py-2 rounded-lg border border-slate-300 bg-white font-semibold"
          >
            <option value="all">
              {tr('Tous les forfaits', 'كل الباقات')}
            </option>
            <option value="starter">
              {language === 'ar'
                ? PLAN_CATALOG.starter.nameAr
                : PLAN_CATALOG.starter.nameFr}
            </option>
            <option value="professional">
              {language === 'ar'
                ? PLAN_CATALOG.professional.nameAr
                : PLAN_CATALOG.professional.nameFr}
            </option>
            <option value="enterprise">
              {language === 'ar'
                ? PLAN_CATALOG.enterprise.nameAr
                : PLAN_CATALOG.enterprise.nameFr}
            </option>
          </select>
        </div>
      </div>

      {/* Mobile Cards (< md) */}
      <div className="md:hidden divide-y divide-slate-200 bg-white">
        {filteredSyndics.map((s) => {
          const days = getDaysRemaining(s.subscriptionExpiry);
          const effective = getEffectiveSubscriptionStatus(
            s,
            Date.now(),
            graceDays,
          );
          const planEntry = PLAN_CATALOG[s.subscriptionPlan];
          return (
            <div
              key={`card-${s.id}`}
              className={`p-4 space-y-3 ${s.archivedAt ? 'opacity-75 bg-slate-50/70' : ''}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-sm text-slate-900 truncate">
                    {s.name}
                  </div>
                  <div className="text-xs text-slate-500">
                    {s.city || tr('Casablanca', 'الدار البيضاء')} ·{' '}
                    {countActiveBuildings(s.buildings)}{' '}
                    {tr('immeuble(s)', 'عمارة(ات)')}
                  </div>
                </div>
                {renderStatusBadge(s)}
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 rounded-lg p-2.5 border border-slate-100">
                <div className="min-w-0">
                  <span className="text-[10px] font-semibold uppercase text-slate-400 block">
                    {tr('Forfait', 'الباقة')}
                  </span>
                  <span className="font-bold text-slate-800 truncate block">
                    {planEntry
                      ? language === 'ar'
                        ? planEntry.nameAr
                        : planEntry.nameFr
                      : t(`subscription.plans.${s.subscriptionPlan}`)}{' '}
                    ({PLANS[s.subscriptionPlan]?.price} DH)
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-semibold uppercase text-slate-400 block">
                    {tr('Échéance', 'تاريخ الانتهاء')}
                  </span>
                  <span className="font-mono font-semibold text-slate-700 block">
                    {s.subscriptionExpiry
                      ? new Date(
                          parseExpiryMs(s.subscriptionExpiry),
                        ).toLocaleDateString(
                          language === 'ar' ? 'ar-MA' : 'fr-MA',
                        )
                      : '—'}
                  </span>
                  {!s.archivedAt &&
                    days !== null &&
                    effective !== 'cancelled' && (
                      <span
                        className={`text-[10px] font-mono ${
                          days <= 0
                            ? 'text-rose-600 font-bold'
                            : days <= 15
                              ? 'text-amber-600 font-semibold'
                              : 'text-slate-400'
                        }`}
                      >
                        {days > 0
                          ? tr(`Reste ${days} j`, `متبقي ${days} يوم`)
                          : tr(`Échu (${days} j)`, `منتهي (${days} يوم)`)}
                      </span>
                    )}
                </div>
              </div>

              <div className="text-xs text-slate-600 flex flex-wrap gap-x-3 gap-y-1">
                <span className="truncate">{s.email || '—'}</span>
                {s.phone && (
                  <span className="font-mono text-slate-500">
                    {s.phone}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleOpenManage(s)}
                  className="flex-1 min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition-colors"
                >
                  {t('adminPortal.manageBtn')}
                </button>
                {s.archivedAt ? (
                  <button
                    type="button"
                    disabled={restoreMutation.isPending}
                    onClick={() => void restoreMutation.mutateAsync(s.id)}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-emerald-300 text-emerald-700 hover:bg-emerald-50 font-bold text-xs"
                  >
                    {tr('Restaurer', 'استعادة')}
                  </button>
                ) : archiveConfirmId === s.id ? (
                  <span className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={archiveMutation.isPending}
                      onClick={() =>
                        void archiveMutation.mutateAsync(s.id)
                      }
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs"
                    >
                      {tr('Confirmer', 'تأكيد')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setArchiveConfirmId(null)}
                      className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-600 text-xs"
                    >
                      ✕
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    title={tr('Archiver ce cabinet', 'أرشفة هذا المكتب')}
                    onClick={() => setArchiveConfirmId(s.id)}
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:text-rose-600 hover:border-rose-200"
                  >
                    <TrashIcon />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="hidden md:block overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200 text-xs sm:text-sm">
          <thead className="bg-slate-50">
            <tr>
              <th className="px-4 py-3 text-start font-bold text-slate-500 uppercase text-xs">
                {t('adminPortal.colCompany')}
              </th>
              <th className="px-4 py-3 text-start font-bold text-slate-500 uppercase text-xs">
                {tr('Contact / Email', 'البريد والهاتف')}
              </th>
              <th className="px-4 py-3 text-start font-bold text-slate-500 uppercase text-xs">
                ICE / RC
              </th>
              <th className="px-4 py-3 text-center font-bold text-slate-500 uppercase text-xs">
                {t('adminPortal.colBuildings')}
              </th>
              <th className="px-4 py-3 text-start font-bold text-slate-500 uppercase text-xs">
                {t('adminPortal.colPlan')}
              </th>
              <th className="px-4 py-3 text-start font-bold text-slate-500 uppercase text-xs">
                {t('adminPortal.colStatus')}
              </th>
              <th className="px-4 py-3 text-end font-bold text-slate-500 uppercase text-xs">
                {t('adminPortal.colActions')}
              </th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-slate-100">
            {filteredSyndics.map((s) => {
              const days = getDaysRemaining(s.subscriptionExpiry);
              const effective = getEffectiveSubscriptionStatus(
                s,
                Date.now(),
                graceDays,
              );
              const planEntry = PLAN_CATALOG[s.subscriptionPlan];
              return (
                <tr
                  key={s.id}
                  className={`hover:bg-slate-50 ${s.archivedAt ? 'opacity-75 bg-slate-50/70' : ''}`}
                >
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <div className="font-bold text-slate-900">
                      {s.name}
                    </div>
                    <div className="text-xs text-slate-500">
                      {s.city || tr('Casablanca', 'الدار البيضاء')}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap text-xs text-slate-600">
                    <div className="font-semibold text-slate-800">
                      {s.email || '—'}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono">
                      {s.phone || '—'}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap font-mono text-xs text-slate-600">
                    <div>
                      ICE : {s.ice || tr('Non renseigné', 'غير محدد')}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      RC : {s.rc || tr('Non renseigné', 'غير محدد')}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 text-center font-mono font-bold text-slate-800">
                    {countActiveBuildings(s.buildings)}
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <span
                      className={`px-2.5 py-0.5 inline-flex text-xs font-bold rounded-full ${
                        s.subscriptionPlan === 'enterprise'
                          ? 'bg-slate-900 text-amber-300'
                          : s.subscriptionPlan === 'professional'
                            ? 'bg-teal-100 text-teal-800'
                            : 'bg-slate-100 text-slate-800'
                      }`}
                    >
                      {planEntry
                        ? language === 'ar'
                          ? planEntry.nameAr
                          : planEntry.nameFr
                        : t(`subscription.plans.${s.subscriptionPlan}`)}{' '}
                      ({PLANS[s.subscriptionPlan]?.price} DH)
                    </span>
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <div className="flex items-center gap-2">
                      {renderStatusBadge(s)}
                      <span className="font-mono text-xs text-slate-600">
                        {s.subscriptionExpiry
                          ? new Date(
                              parseExpiryMs(s.subscriptionExpiry),
                            ).toLocaleDateString(
                              language === 'ar' ? 'ar-MA' : 'fr-MA',
                            )
                          : '—'}
                      </span>
                    </div>
                    {!s.archivedAt &&
                      days !== null &&
                      effective !== 'cancelled' && (
                        <div
                          className={`text-[11px] font-mono mt-0.5 ${
                            days <= 0
                              ? 'text-rose-600'
                              : days <= 15
                                ? 'text-amber-600 font-semibold'
                                : 'text-slate-400'
                          }`}
                        >
                          {days > 0
                            ? tr(
                                `Reste ${days} j`,
                                `متبقي ${days} يوم`,
                              )
                            : tr(
                                `Échu (${days} j)`,
                                `منتهي (${days} يوم)`,
                              )}
                        </div>
                      )}
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap text-end">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleOpenManage(s)}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition-colors"
                      >
                        {t('adminPortal.manageBtn')}
                      </button>
                      {s.archivedAt ? (
                        <button
                          type="button"
                          disabled={restoreMutation.isPending}
                          onClick={() =>
                            void restoreMutation.mutateAsync(s.id)
                          }
                          className="px-2.5 py-1.5 rounded-lg border border-emerald-300 text-emerald-700 hover:bg-emerald-50 font-bold text-xs transition-colors"
                        >
                          {tr('Restaurer', 'استعادة')}
                        </button>
                      ) : archiveConfirmId === s.id ? (
                        <span className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={archiveMutation.isPending}
                            onClick={() =>
                              void archiveMutation.mutateAsync(s.id)
                            }
                            className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs"
                          >
                            {tr('Confirmer', 'تأكيد')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setArchiveConfirmId(null)}
                            className="px-2 py-1 rounded border border-slate-300 text-slate-600 text-xs"
                          >
                            ✕
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          title={tr(
                            'Archiver ce cabinet',
                            'أرشفة هذا المكتب',
                          )}
                          onClick={() => setArchiveConfirmId(s.id)}
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-rose-600 hover:border-rose-200 transition-colors"
                        >
                          <TrashIcon />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {filteredSyndics.length === 0 && (
        <div className="py-12 px-4 text-center border-t border-slate-100">
          <p className="text-sm font-bold text-slate-800">
            {syndics.length === 0
              ? tr(
                  'Aucun cabinet Syndic enregistré (Mode Production)',
                  'لا يوجد أي مكتب سنديك مسجل حالياً (وضع الإنتاج)',
                )
              : tr(
                  'Aucun cabinet ne correspond aux filtres appliqués.',
                  'لا توجد مكاتب مطابقة لخيارات البحث.',
                )}
          </p>
          {syndics.length === 0 && (
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              {tr(
                "La base de données est vierge de toute donnée de démonstration. Les nouveaux cabinets créés via les offres de la page d'accueil ou via le bouton '+ Nouveau Cabinet Syndic' s'afficheront ici en temps réel.",
                'قاعدة البيانات خالية من أي بيانات تجريبية. ستظهر مكاتب السنديك الجديدة المسجلة عبر صفحة الباقات أو عبر زر الإضافة هنا فوراً.',
              )}
            </p>
          )}
        </div>
      )}
    </Card>
  );
};

export default AdminCabinetsTab;
