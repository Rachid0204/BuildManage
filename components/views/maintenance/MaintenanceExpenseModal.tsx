import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { recordMaintenanceExpense } from '../../../firebase/services';
import type { Building, MaintenanceRequest } from '../../../types';
import Button from '../../common/Button';
import Modal from '../../common/Modal';
import { useI18n } from '../../../hooks/useI18n';
import { useToast } from '../../common/Toast';

interface MaintenanceExpenseModalProps {
  building: Building;
  request: MaintenanceRequest;
  providerName: (id?: string) => string;
  onClose: () => void;
}

/** 1-click posting of a maintenance intervention as an accounting expense (courant or réserve fund). */
const MaintenanceExpenseModal: React.FC<MaintenanceExpenseModalProps> = ({
  building,
  request,
  providerName,
  onClose,
}) => {
  const { tr } = useI18n();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const expenseRequest = request;
  const [expenseAmount, setExpenseAmount] = useState(String(request.cost ?? request.providerProposedCost ?? ''));
  const [expenseFundType, setExpenseFundType] = useState<'courant' | 'reserve'>('courant');
  const [expenseInvoiceRef, setExpenseInvoiceRef] = useState(request.invoiceRef || request.providerInvoiceRef || '');
  const [isPostingExpense, setIsPostingExpense] = useState(false);

  return (
    <Modal
      isOpen
      onClose={() => {
        if (!isPostingExpense) onClose();
      }}
      title={tr(
        `Comptabiliser l'intervention en dépense · #${expenseRequest.id.toUpperCase()}`,
        `تسجيل التدخل كمصروف محاسبي · #${expenseRequest.id.toUpperCase()}`,
      )}
      footer={
        <div className="flex justify-end gap-2">
          <Button
            variant="secondary"
            onClick={() => onClose()}
            disabled={isPostingExpense}
          >
            {tr('Annuler', 'إلغاء')}
          </Button>
          <Button
            disabled={
              isPostingExpense ||
              !Number.isFinite(Number(expenseAmount)) ||
              Number(expenseAmount) <= 0
            }
            onClick={async () => {
              setIsPostingExpense(true);
              try {
                await recordMaintenanceExpense({
                  buildingId: building.id,
                  requestId: expenseRequest.id,
                  amount: Number(expenseAmount),
                  fundType: expenseFundType,
                  ...(expenseInvoiceRef.trim()
                    ? { invoiceNumber: expenseInvoiceRef.trim() }
                    : {}),
                });
                await Promise.all([
                  queryClient.invalidateQueries({ queryKey: ['maintenance', building.id] }),
                  queryClient.invalidateQueries({ queryKey: ['syndics'] }),
                  queryClient.invalidateQueries({ queryKey: ['financialReport', building.id] }),
                ]);
                showToast(
                  tr(
                    'Dépense enregistrée dans le journal comptable de la copropriété.',
                    'تم تسجيل المصروف في السجل المحاسبي للإقامة.',
                  ),
                  'success',
                );
                onClose();
              } catch (err: any) {
                showToast(
                  err?.message ||
                    tr("Impossible d'enregistrer la dépense.", 'تعذر تسجيل المصروف.'),
                  'error',
                );
              } finally {
                setIsPostingExpense(false);
              }
            }}
          >
            {isPostingExpense
              ? tr('Comptabilisation...', 'جاري التسجيل...')
              : tr('Confirmer & Débiter le compte', 'تأكيد وخصم المصروف')}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 text-xs sm:text-sm">
        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
          <p className="font-bold text-slate-900">
            {expenseRequest.title || expenseRequest.description}
          </p>
          <p className="text-xs text-slate-600 mt-0.5">
            {tr('Prestataire :', 'المهني:')}{' '}
            <strong>
              {providerName(expenseRequest.prestataireId || expenseRequest.assignedTo) || '—'}
            </strong>
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {tr('Montant TTC à comptabiliser (MAD) *', 'المبلغ الإجمالي للمصروف (درهم) *')}
            </label>
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={expenseAmount}
              onChange={(e) => setExpenseAmount(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono font-bold"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {tr('Compte à débiter', 'الحساب المخصوم منه')}
            </label>
            <select
              value={expenseFundType}
              onChange={(e) => setExpenseFundType(e.target.value as 'courant' | 'reserve')}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            >
              <option value="courant">{tr('Compte Courant (Charges courantes)', 'الحساب الجاري')}</option>
              <option value="reserve">{tr('Fonds de Réserve (Gros travaux)', 'صندوق الاحتياط')}</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            {tr('N° Facture / Pièce comptable', 'رقم الفاتورة / السند المحاسبي')}
          </label>
          <input
            type="text"
            value={expenseInvoiceRef}
            onChange={(e) => setExpenseInvoiceRef(e.target.value)}
            placeholder="Ex: FAC-2026-441"
            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
          />
        </div>
      </div>
    </Modal>
  );
};

export default MaintenanceExpenseModal;
