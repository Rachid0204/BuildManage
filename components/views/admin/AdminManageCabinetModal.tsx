import React, { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Button from '../../common/Button';
import Modal from '../../common/Modal';
import { useI18n } from '../../../hooks/useI18n';
import { saveSyndic } from '../../../firebase/services';
import { PLANS, PLAN_CATALOG, countActiveBuildings } from '../../../utils/subscriptionPolicy';
import { getMethodBadgeMeta } from './adminBillingHelpers';
import AdminCounterPaymentFieldset from './AdminCounterPaymentFieldset';
import type {
  AdminPlatformBillingConfig,
  SubscriptionPayment,
  SubscriptionPlan,
  SubscriptionStatus,
  Syndic,
} from '../../../types';

interface AdminManageCabinetModalProps {
  syndic: Syndic;
  selectedSyndicPayments: SubscriptionPayment[];
  adminBillingConfig?: AdminPlatformBillingConfig;
  archivePending: boolean;
  restorePending: boolean;
  onArchive: (id: string) => Promise<unknown>;
  onRestore: (id: string) => Promise<unknown>;
  onUpdateSyndicState: (updater: (prev: Syndic | null) => Syndic | null) => void;
  onDownloadInvoice: (payment: SubscriptionPayment) => Promise<void>;
  onPreviewProof: (proofUrl: string) => Promise<void>;
  onOpenVoid: (payment: SubscriptionPayment) => void;
  onClose: () => void;
}

/** Full CRUD Manage Cabinet modal: coordinates, subscription plan/status/expiry, counter payment, payment history, and archive/restore. */
const AdminManageCabinetModal: React.FC<AdminManageCabinetModalProps> = ({
  syndic: selectedSyndic,
  selectedSyndicPayments,
  adminBillingConfig,
  archivePending,
  restorePending,
  onArchive,
  onRestore,
  onUpdateSyndicState,
  onDownloadInvoice: handleDownloadInvoice,
  onPreviewProof: handlePreviewProof,
  onOpenVoid,
  onClose,
}) => {
  const { tr, language } = useI18n();
  const queryClient = useQueryClient();
  const archiveMutation = { isPending: archivePending, mutateAsync: onArchive };
  const restoreMutation = { isPending: restorePending, mutateAsync: onRestore };

  const [editName, setEditName] = useState(selectedSyndic.name || '');
  const [editEmail, setEditEmail] = useState(selectedSyndic.email || '');
  const [editPhone, setEditPhone] = useState(selectedSyndic.phone || '');
  const [editCity, setEditCity] = useState(selectedSyndic.city || '');
  const [editAddress, setEditAddress] = useState(selectedSyndic.address || '');
  const [editIce, setEditIce] = useState(selectedSyndic.ice || '');
  const [editRc, setEditRc] = useState(selectedSyndic.rc || '');
  const [editTaxId, setEditTaxId] = useState(selectedSyndic.taxId || '');
  const [editPlan, setEditPlan] = useState<SubscriptionPlan>(selectedSyndic.subscriptionPlan);
  const [editStatus, setEditStatus] = useState<SubscriptionStatus>(selectedSyndic.subscriptionStatus);
  const [editExpiry, setEditExpiry] = useState(
    (selectedSyndic.subscriptionExpiry || new Date().toISOString()).split('T')[0],
  );
  const [archiveConfirmId, setArchiveConfirmId] = useState<string | null>(null);

  useEffect(() => {
    setEditPlan(selectedSyndic.subscriptionPlan);
    setEditStatus(selectedSyndic.subscriptionStatus);
    if (selectedSyndic.subscriptionExpiry) {
      setEditExpiry(new Date(selectedSyndic.subscriptionExpiry).toISOString().split('T')[0]);
    }
  }, [selectedSyndic.subscriptionPlan, selectedSyndic.subscriptionStatus, selectedSyndic.subscriptionExpiry]);

  const updateSyndicMutation = useMutation({
    mutationFn: saveSyndic,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['syndics'] });
      onClose();
    },
  });

  const handleSaveSyndic = async () => {
    if (!selectedSyndic) {
      throw new Error(tr('Sélectionnez un cabinet.', 'حدد مكتباً.'));
    }
    if (editName.trim().length < 2) {
      throw new Error(
        tr(
          'Le nom du cabinet doit contenir au moins 2 caractères.',
          'يجب أن يحتوي اسم المكتب على حرفين على الأقل.',
        ),
      );
    }
    if (editEmail.trim() && !/^\S+@\S+\.\S+$/.test(editEmail.trim())) {
      throw new Error(
        tr('Adresse email invalide.', 'عنوان البريد الإلكتروني غير صالح.'),
      );
    }
    if (!editExpiry || Number.isNaN(Date.parse(editExpiry))) {
      throw new Error(
        tr('Indiquez une date de fin valide.', 'أدخل تاريخ انتهاء صالحاً.'),
      );
    }
    const normalizedExpiry = /^\d{4}-\d{2}-\d{2}$/.test(editExpiry.trim())
      ? `${editExpiry.trim()}T23:59:59.999Z`
      : new Date(editExpiry).toISOString();

    return updateSyndicMutation.mutateAsync({
      ...selectedSyndic,
      name: editName.trim(),
      email: editEmail.trim(),
      phone: editPhone.trim(),
      city: editCity.trim(),
      address: editAddress.trim(),
      ice: editIce.trim(),
      rc: editRc.trim(),
      taxId: editTaxId.trim(),
      subscriptionPlan: editPlan,
      subscriptionStatus: editStatus,
      subscriptionExpiry: normalizedExpiry,
    });
  };

  return (
    <Modal
      isOpen
      onSubmit={handleSaveSyndic}
      busy={updateSyndicMutation.isPending}
      onClose={() => onClose()}
      maxWidthClass="max-w-2xl"
      title={`${tr('Gérer le Cabinet :', 'إدارة المكتب :')} ${selectedSyndic.name}`}
      footer={
        <div className="flex w-full justify-between items-center gap-2">
          <div>
            {selectedSyndic.archivedAt ? (
              <Button
                variant="secondary"
                disabled={restoreMutation.isPending}
                onClick={async () => {
                  await restoreMutation.mutateAsync(selectedSyndic.id);
                }}
              >
                {tr('Restaurer ce cabinet', 'استعادة المكتب')}
              </Button>
            ) : archiveConfirmId === selectedSyndic.id ? (
              <div className="inline-flex items-center gap-1.5">
                <Button
                  variant="danger"
                  disabled={archiveMutation.isPending}
                  onClick={async () => {
                    await archiveMutation.mutateAsync(selectedSyndic.id);
                    onClose();
                  }}
                >
                  {tr("Confirmer l'archivage", 'تأكيد الأرشفة')}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => setArchiveConfirmId(null)}
                >
                  {tr('Non', 'لا')}
                </Button>
              </div>
            ) : (
              <Button
                variant="danger"
                onClick={() => setArchiveConfirmId(selectedSyndic.id)}
              >
                {tr('Archiver ce cabinet', 'أرشفة المكتب')}
              </Button>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              onClick={() => onClose()}
            >
              {tr('Annuler', 'إلغاء')}
            </Button>
            <Button
              type="submit"
              disabled={updateSyndicMutation.isPending}
              className="bg-teal-700 hover:bg-teal-800 text-white font-bold"
            >
              {tr('Enregistrer les modifications', 'حفظ التعديلات')}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        {selectedSyndic.archivedAt && (
          <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 font-semibold">
            {tr(
              'Ce cabinet est archivé. Ses accès d’écriture sont suspendus jusqu’à sa restauration.',
              'هذا المكتب مؤرشف. صلاحيات الكتابة معلقة حتى استعادته.',
            )}
          </div>
        )}

        {/* Cabinet Coordinates CRUD */}
        <fieldset className="border border-slate-200 rounded-xl p-3.5 space-y-3">
          <legend className="px-1.5 font-bold text-slate-800">
            {tr('Coordonnées du cabinet', 'بيانات المكتب')}
          </legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {tr('Raison sociale *', 'الاسم التجاري *')}
              </label>
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full p-2 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {tr('Email de contact', 'البريد الإلكتروني')}
              </label>
              <input
                type="email"
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
                className="w-full p-2 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {tr('Téléphone', 'الهاتف')}
              </label>
              <input
                type="text"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                className="w-full p-2 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {tr('Ville', 'المدينة')}
              </label>
              <input
                type="text"
                value={editCity}
                onChange={(e) => setEditCity(e.target.value)}
                className="w-full p-2 rounded-lg border border-slate-300"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">
                {tr('Adresse', 'العنوان')}
              </label>
              <input
                type="text"
                value={editAddress}
                onChange={(e) => setEditAddress(e.target.value)}
                className="w-full p-2 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                ICE
              </label>
              <input
                type="text"
                value={editIce}
                onChange={(e) => setEditIce(e.target.value)}
                className="w-full p-2 rounded-lg border border-slate-300 font-mono"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  RC
                </label>
                <input
                  type="text"
                  value={editRc}
                  onChange={(e) => setEditRc(e.target.value)}
                  className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  IF / Tax ID
                </label>
                <input
                  type="text"
                  value={editTaxId}
                  onChange={(e) => setEditTaxId(e.target.value)}
                  className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                />
              </div>
            </div>
          </div>
        </fieldset>

        {/* Subscription Plan & Status */}
        <fieldset className="border border-slate-200 rounded-xl p-3.5 space-y-3">
          <legend className="px-1.5 font-bold text-slate-800">
            {tr('Paramètres d’abonnement', 'إعدادات الاشتراك')}
          </legend>
          <div>
            <label className="block font-bold text-slate-700 mb-1">
              {tr('Forfait SaaS :', 'باقة الاشتراك SaaS :')}
            </label>
            <select
              value={editPlan}
              onChange={(e) =>
                setEditPlan(e.target.value as SubscriptionPlan)
              }
              className="w-full p-2.5 rounded-lg border border-slate-300 bg-white font-semibold"
            >
              {(['starter', 'professional', 'enterprise'] as const).map(
                (planKey) => {
                  const entry = PLAN_CATALOG[planKey];
                  return (
                    <option key={planKey} value={planKey}>
                      {language === 'ar'
                        ? `${entry.nameAr} — ${PLANS[planKey].price} درهم/شهر (${entry.limitLabelAr})`
                        : `${entry.nameFr} — ${PLANS[planKey].price} MAD/mois (${entry.limitLabelFr})`}
                    </option>
                  );
                },
              )}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {tr('Statut du compte :', 'حالة الحساب :')}
              </label>
              <select
                value={editStatus}
                onChange={(e) =>
                  setEditStatus(e.target.value as SubscriptionStatus)
                }
                className="w-full p-2.5 rounded-lg border border-slate-300 bg-white font-semibold"
              >
                <option value="active">{tr('Actif', 'نشط')}</option>
                <option value="trialing">
                  {tr('Essai gratuit', 'تجريبي')}
                </option>
                <option value="expired">
                  {tr('Expiré', 'منتهي الصلاحية')}
                </option>
                <option value="cancelled">{tr('Suspendu', 'معلق')}</option>
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {tr("Date d'échéance :", 'تاريخ انتهاء الصلاحية :')}
              </label>
              <input
                type="date"
                value={editExpiry}
                onChange={(e) => setEditExpiry(e.target.value)}
                className="w-full p-2.5 rounded-lg border border-slate-300 font-mono"
              />
            </div>
          </div>
        </fieldset>

        <AdminCounterPaymentFieldset
          selectedSyndic={selectedSyndic}
          editPlan={editPlan}
          adminBillingConfig={adminBillingConfig}
          onPaymentRecorded={(nextStatus, nextExpiry) => {
            setEditStatus(nextStatus);
            if (nextExpiry) setEditExpiry(nextExpiry.split('T')[0]);
            onUpdateSyndicState((prev) =>
              prev
                ? {
                    ...prev,
                    subscriptionPlan: editPlan,
                    subscriptionStatus: nextStatus,
                    subscriptionExpiry: nextExpiry || prev.subscriptionExpiry,
                  }
                : null,
            );
          }}
          onDownloadInvoice={handleDownloadInvoice}
        />

        {/* Cabinet Payment History */}
        <div className="p-3.5 bg-white rounded-xl border border-slate-200 space-y-2">
          <div className="font-bold text-slate-800">
            {tr(
              `Historique des paiements SaaS (${selectedSyndicPayments.length})`,
              `سجل مدفوعات الاشتراك (${selectedSyndicPayments.length})`,
            )}
          </div>
          {selectedSyndicPayments.length === 0 ? (
            <p className="text-slate-500">
              {tr(
                'Aucun paiement encaissé pour ce cabinet.',
                'لا توجد مدفوعات مسجلة لهذا المكتب.',
              )}
            </p>
          ) : (
            <div className="space-y-1.5 max-h-44 overflow-y-auto">
              {selectedSyndicPayments.map((p) => {
                const methodBadge = getMethodBadgeMeta(p.method, tr);
                return (
                  <div
                    key={p.id}
                    className={`flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg border text-[11px] ${
                      p.voidedAt
                        ? 'bg-slate-50 border-slate-200 text-slate-500'
                        : 'bg-slate-50/50 border-slate-200'
                    }`}
                  >
                    <div>
                      <span className="font-mono font-bold text-slate-800">
                        {p.amount} MAD
                      </span>
                      {p.currency &&
                        p.currency !== 'MAD' &&
                        p.chargedAmount !== undefined && (
                          <span className="text-slate-500 ms-1">
                            ({p.chargedAmount} {p.currency})
                          </span>
                        )}{' '}
                      · {p.months} {tr('mois', 'أشهر')} ({p.plan}) ·{' '}
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${methodBadge.badgeClass}`}
                      >
                        {methodBadge.label}
                      </span>{' '}
                      · <span className="font-mono">{p.reference}</span>
                      {p.invoiceNumber && (
                        <span className="ms-1.5 font-mono text-teal-800 font-bold">
                          ({p.invoiceNumber})
                        </span>
                      )}
                      <div className="text-slate-400">
                        {new Date(p.createdAt).toLocaleDateString('fr-MA')}
                        {p.voidedAt && p.voidReason
                          ? ` · ${tr('Annulé', 'ملغى')}: ${p.voidReason}`
                          : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleDownloadInvoice(p)}
                        className="px-2 py-1 rounded border border-teal-300 bg-teal-50/60 text-teal-900 hover:bg-teal-100 font-semibold"
                      >
                        {tr('PDF', 'PDF')}
                      </button>
                      {p.proofUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            void handlePreviewProof(p.proofUrl as string)
                          }
                          className="px-2 py-1 rounded border border-slate-300 text-slate-700 hover:bg-slate-100 font-semibold"
                        >
                          {tr('Justificatif', 'الوصل')}
                        </button>
                      )}
                      {!p.voidedAt && (
                        <button
                          type="button"
                          onClick={() => onOpenVoid(p)}
                          className="px-2 py-1 rounded border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold"
                        >
                          {tr('Annuler', 'إلغاء')}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Attached Buildings */}
        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
          <div className="font-bold text-slate-800">
            {tr(
              `Immeubles rattachés (${countActiveBuildings(selectedSyndic.buildings)}) :`,
              `العمارات التابعة (${countActiveBuildings(selectedSyndic.buildings)}) :`,
            )}
          </div>
          {(selectedSyndic.buildings || []).length === 0 ? (
            <div className="text-slate-500 text-[11px]">
              {tr('Aucun immeuble actif.', 'لا توجد عمارات نشطة.')}
            </div>
          ) : (
            (selectedSyndic.buildings || []).map((b) => (
              <div
                key={b.id}
                className="flex justify-between text-slate-600 font-mono text-[11px]"
              >
                <span>
                  • {b.name} ({b.city})
                </span>
                <span>
                  {b.apartments?.length || 0} {tr('lots', 'شقة')} ·{' '}
                  {b.residents?.length || 0} {tr('résidents', 'ساكن')}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </Modal>
  );
};

export default AdminManageCabinetModal;
