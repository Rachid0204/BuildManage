import React, { useState } from 'react';
import Button from '../../common/Button';
import Modal from '../../common/Modal';
import { useI18n } from '../../../hooks/useI18n';
import type { SubscriptionBankTransferRequest, SubscriptionPayment } from '../../../types';

interface AdminVoidPaymentModalProps {
  voidTarget: SubscriptionPayment;
  isPending: boolean;
  voidError: string;
  onSetError: (err: string) => void;
  onConfirmVoid: (paymentId: string, reason: string) => Promise<unknown>;
  onClose: () => void;
}

/** Confirmation modal to void an erroneously recorded SaaS subscription payment and restore prior cabinet state. */
export const AdminVoidPaymentModal: React.FC<AdminVoidPaymentModalProps> = ({
  voidTarget,
  isPending,
  voidError,
  onSetError: setVoidError,
  onConfirmVoid,
  onClose,
}) => {
  const { tr } = useI18n();
  const [voidReason, setVoidReason] = useState('');
  const voidPaymentMutation = {
    isPending,
    mutateAsync: ({ paymentId, reason }: { paymentId: string; reason: string }) =>
      onConfirmVoid(paymentId, reason),
  };

  return (
    <Modal
      isOpen
      onClose={() => onClose()}
      busy={voidPaymentMutation.isPending}
      title={tr(
        'Annuler un paiement d’abonnement',
        'إلغاء دفع اشتراك',
      )}
      onSubmit={async () => {
        if (voidReason.trim().length < 3) {
          const msg = tr(
            'Saisissez un motif d’annulation (min. 3 caractères).',
            'أدخل سبب الإلغاء (3 أحرف على الأقل).',
          );
          setVoidError(msg);
          throw new Error(msg);
        }
        await voidPaymentMutation.mutateAsync({
          paymentId: voidTarget.id,
          reason: voidReason.trim(),
        });
      }}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => onClose()}>
            {tr('Fermer', 'إغلاق')}
          </Button>
          <Button
            type="submit"
            variant="danger"
            disabled={voidPaymentMutation.isPending}
          >
            {tr("Confirmer l'annulation", 'تأكيد الإلغاء')}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 text-xs">
        {voidError && (
          <div
            role="alert"
            className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-semibold"
          >
            {voidError}
          </div>
        )}
        <p className="text-slate-700">
          {tr(
            `Paiement ${voidTarget.amount} MAD (réf. ${voidTarget.reference}). L’annulation retire ce paiement des rapports encaissés, libère la référence bancaire et rétablit automatiquement l’état précédent de l’abonnement (forfait, statut et date d’échéance) lorsque le dernier paiement est annulé.`,
            `دفع بمبلغ ${voidTarget.amount} درهم (مرجع ${voidTarget.reference}). سيؤدي الإلغاء إلى سحبه من التقارير وتحرير المرجع البنكي واستعادة حالة الاشتراك السابقة تلقائياً عند إلغاء آخر دفعة.`,
          )}
        </p>
        <div>
          <label className="block font-bold text-slate-700 mb-1">
            {tr("Motif de l'annulation *", 'سبب الإلغاء *')}
          </label>
          <textarea
            rows={3}
            value={voidReason}
            onChange={(e) => setVoidReason(e.target.value)}
            placeholder={tr(
              'Ex: Erreur de saisie, virement rejeté...',
              'مثال: خطأ في الإدخال، رفض التحويل...',
            )}
            className="w-full p-2.5 rounded-lg border border-slate-300"
          />
        </div>
      </div>
    </Modal>
  );
};

interface AdminRejectTransferModalProps {
  rejectTarget: SubscriptionBankTransferRequest;
  busyRequestId: string | null;
  onConfirmReject: (reason: string) => Promise<void>;
  onClose: () => void;
}

/** Confirmation modal to reject an offline bank transfer / cash declaration with a mandatory reason. */
export const AdminRejectTransferModal: React.FC<AdminRejectTransferModalProps> = ({
  rejectTarget,
  busyRequestId,
  onConfirmReject,
  onClose,
}) => {
  const { tr } = useI18n();
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState('');

  const handleConfirmRejectTransfer = async () => {
    if (rejectReason.trim().length < 3) {
      const msg = tr(
        'Indiquez un motif de rejet (min. 3 caractères).',
        'أدخل سبب الرفض (3 أحرف على الأقل).',
      );
      setRejectError(msg);
      throw new Error(msg);
    }
    try {
      await onConfirmReject(rejectReason.trim());
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : tr('Impossible de rejeter la demande.', 'تعذر رفض الطلب.');
      setRejectError(msg);
      throw err;
    }
  };

  return (
    <Modal
      isOpen
      onClose={() => onClose()}
      busy={busyRequestId === rejectTarget.id}
      title={tr(
        'Rejeter une demande de virement bancaire',
        'رفض طلب التحويل البنكي',
      )}
      onSubmit={handleConfirmRejectTransfer}
      footer={
        <div className="flex justify-end gap-2">
          <Button
            variant="secondary"
            onClick={() => onClose()}
          >
            {tr('Fermer', 'إغلاق')}
          </Button>
          <Button
            type="submit"
            variant="danger"
            disabled={busyRequestId === rejectTarget.id}
          >
            {tr('Confirmer le rejet', 'تأكيد الرفض')}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 text-xs">
        {rejectError && (
          <div
            role="alert"
            className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-semibold"
          >
            {rejectError}
          </div>
        )}
        <p className="text-slate-700">
          {tr(
            `Cabinet ${rejectTarget.syndicName} — Virement ${rejectTarget.amount} MAD (réf. ${rejectTarget.transferReference}). Le cabinet restera au statut actuel et la référence sera libérée.`,
            `المكتب ${rejectTarget.syndicName} — تحويل بمبلغ ${rejectTarget.amount} درهم (مرجع ${rejectTarget.transferReference}). سيبقى الاشتراك في حالته الحالية.`,
          )}
        </p>
        <div>
          <label className="block font-bold text-slate-700 mb-1">
            {tr('Motif du rejet *', 'سبب الرفض *')}
          </label>
          <textarea
            rows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder={tr(
              'Ex: Virement non reçu sur le relevé, justificatif illisible, montant incomplet...',
              'مثال: لم يصل التحويل في كشف الحساب، الوصل غير واضح، المبلغ ناقص...',
            )}
            className="w-full p-2.5 rounded-lg border border-slate-300"
          />
        </div>
      </div>
    </Modal>
  );
};
