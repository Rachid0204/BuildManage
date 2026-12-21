import React from 'react';
import { MessageCircle } from 'lucide-react';
import type { Building, Quittance, Syndic } from '../../../../types';
import Button from '../../../common/Button';
import Modal from '../../../common/Modal';
import { QuittanceIcon } from '../../../icons/IconComponents';
import { generateQuittancePDF } from '../../../../services/pdfOnDemand';
import { useAuth } from '../../../../contexts/AuthContext';
import { useI18n } from '../../../../hooks/useI18n';
import { useLegalFramework } from '../../../../hooks/useLegalFramework';
import {
  buildQuittanceConfirmationWhatsApp,
  normalizeMoroccanWhatsAppNumber,
  openWhatsAppChat,
} from '../../../../utils/whatsapp';
import {
  buildPaymentMethodLabels,
  currencyFormatter,
  formatRecordedFund,
} from '../financeConstants';
import type { ReversiblePaymentSummary } from '../financeReportExport';
import type { ReversePaymentModalRequest } from './ReversePaymentModal';

interface QuittancePreviewModalProps {
  building: Building;
  syndic?: Syndic;
  quittance: Quittance | null;
  onClose: () => void;
  reversibleSummary?: ReversiblePaymentSummary;
  onRequestReversePayment?: (request: ReversePaymentModalRequest) => void;
}

const QuittancePreviewModal: React.FC<QuittancePreviewModalProps> = ({
  building,
  syndic,
  quittance,
  onClose,
  reversibleSummary,
  onRequestReversePayment,
}) => {
  const { tr, isAr } = useI18n();
  const { userProfile } = useAuth();
  const { legal } = useLegalFramework();
  if (!quittance) return null;

  const managed = ['admin', 'syndic'].includes(userProfile?.role || '');
  const resident = building.residents.find((r) => r.id === quittance.residentId);
  const canSendWhatsApp =
    managed &&
    !quittance.voidedAt &&
    Boolean(normalizeMoroccanWhatsAppNumber(resident?.phone));
  const paymentMethodLabels = buildPaymentMethodLabels(tr);
  const canReversePayment =
    managed &&
    !quittance.voidedAt &&
    Boolean(quittance.paymentId) &&
    Boolean(reversibleSummary) &&
    Boolean(onRequestReversePayment);

  const buildingTantiemesBase = building.totalTantiemes || 1000;
  const receiptShortLawFr = quittance.legalCitationFr || legal.citations.statuteShortFr;
  const receiptShortLawAr = quittance.legalCitationAr || legal.citations.statuteShortAr;
  const isHistoricalSnapshot = Boolean(
    quittance.legalCitationFr && quittance.legalCitationFr !== legal.citations.statuteShortFr,
  );

  const handleConfirmWhatsApp = () => {
    if (!resident?.phone) return;
    openWhatsAppChat(
      resident.phone,
      buildQuittanceConfirmationWhatsApp({
        residentName: quittance.residentName,
        buildingName: building.name,
        lotLabel: `${tr('Lot', 'شقة')} ${quittance.apartmentNumber}`,
        quittanceNumber: quittance.quittanceNumber,
        amountFormatted: currencyFormatter.format(quittance.amount),
        periodLabel: quittance.periodCovered,
        paymentMethodLabel:
          paymentMethodLabels[quittance.paymentMethod] || quittance.paymentMethod,
        syndicName: syndic?.name || quittance.syndicName,
        isAr,
      }),
    );
  };

  return (
    <Modal
      isOpen={!!quittance}
      onClose={onClose}
      title={tr(
        `Attestation Officielle — ${quittance.quittanceNumber}`,
        `شهادة إبراء رسمية — ${quittance.quittanceNumber}`,
      )}
      footer={
        <div className="flex flex-wrap justify-between items-center w-full gap-2">
          <div className="flex items-center gap-2">
            {canReversePayment && (
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  onRequestReversePayment!({
                    paymentId: quittance.paymentId!,
                    residentName: quittance.residentName,
                    apartmentNumber: quittance.apartmentNumber,
                    quittanceNumber: quittance.quittanceNumber,
                    periodLabel: quittance.periodCovered,
                    amount: reversibleSummary!.totalAmount,
                  })
                }
                className="text-xs text-rose-700 border-rose-200 hover:bg-rose-50"
              >
                {tr('Annuler ce paiement', 'إلغاء هذه الدفعة')}
              </Button>
            )}
            <span className="text-xs text-slate-500 font-mono hidden sm:inline">
              {tr(
                `Conforme ${receiptShortLawFr} · Délivré par le Syndic`,
                `مطابق لـ ${receiptShortLawAr} · مسلم من طرف السنديك`,
              )}
            </span>
          </div>
          <div className="flex flex-wrap gap-2 ms-auto">
            <Button variant="secondary" onClick={onClose}>
              {tr('Fermer', 'إغلاق')}
            </Button>
            {canSendWhatsApp && (
              <Button
                type="button"
                variant="secondary"
                onClick={handleConfirmWhatsApp}
                className="text-emerald-800 border-emerald-300 bg-emerald-50 hover:bg-emerald-100 flex items-center gap-1.5"
              >
                <MessageCircle className="w-4 h-4" />
                <span>{tr('Confirmer WhatsApp', 'تأكيد واتساب')}</span>
              </Button>
            )}
            <Button
              onClick={() => {
                const apt = building.apartments.find((a) => a.id === quittance.apartmentId);
                const res = building.residents.find((r) => r.id === quittance.residentId);
                generateQuittancePDF(quittance, building, syndic, apt, res);
              }}
              className="bg-teal-700 hover:bg-teal-800 text-white flex items-center gap-1.5"
            >
              <QuittanceIcon />
              <span>{tr('Télécharger le PDF Réglementaire', 'تحميل الوصل الرسمي PDF')}</span>
            </Button>
          </div>
        </div>
      }
    >
      <div className="p-6 bg-slate-50 border-2 border-teal-800/40 rounded-xl space-y-5 text-slate-800 shadow-inner">
        {quittance.voidedAt && (
          <div className="p-3 rounded-lg bg-rose-100 border-2 border-rose-500 text-rose-900 text-center space-y-1">
            <p className="text-sm font-extrabold tracking-widest uppercase">
              {tr('QUITTANCE ANNULÉE — SANS VALEUR LIBÉRATOIRE', 'وصل ملغى — لا يُعتد به لإبراء الذمة')}
            </p>
            <p className="text-xs">
              {tr('Annulée le', 'أُلغي في')}{' '}
              {new Date(quittance.voidedAt).toLocaleDateString(isAr ? 'ar-MA' : 'fr-MA')}
              {quittance.voidReason ? ` · ${quittance.voidReason}` : ''}
            </p>
          </div>
        )}
        <div className="text-center pb-4 border-b-2 border-teal-800/20">
          <p className="text-[11px] font-bold tracking-widest text-teal-900 uppercase">
            {tr('ROYAUME DU MAROC  ·  SYNDICAT DES COPROPRIÉTAIRES', 'المملكة المغربية  ·  اتحاد الملاك المشتركين')}
          </p>
          <h3 className="text-base font-extrabold text-teal-950 mt-1 uppercase tracking-tight">
            {tr('Quittance de Paiement des Charges de Copropriété', 'وصل أداء مساهمات الملكية المشتركة')}
          </h3>
          <p className="text-[10px] text-slate-500 mt-0.5">
            {isHistoricalSnapshot
              ? tr(
                  `En vertu du cadre légal en vigueur à l'émission : ${receiptShortLawFr}`,
                  `بموجب الإطار القانوني الجاري به العمل وقت الإصدار: ${receiptShortLawAr}`,
                )
              : tr(
                  `En vertu de la ${legal.citations.statuteFullTitleFr}`,
                  `بموجب ${legal.citations.statuteFullTitleAr}`,
                )}
          </p>
          <div className="inline-block bg-teal-100/70 border border-teal-300 text-teal-900 font-mono text-xs px-3 py-0.5 rounded font-bold mt-2">
            {tr('Réf:', 'المرجع:')} {quittance.quittanceNumber} · {tr('Émise le', 'صادر في')}{' '}
            {new Date(quittance.createdAt).toLocaleDateString(isAr ? 'ar-MA' : 'fr-MA')}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="p-3 bg-white rounded border border-slate-200 space-y-1">
            <span className="font-bold text-teal-800 block text-[11px] uppercase">
              {tr('Copropriété & Syndic', 'الملكية المشتركة والسنديك')}
            </span>
            <p className="font-bold text-slate-900">{building.name}</p>
            <p className="text-slate-600">{building.address}, {building.city}</p>
            <p className="text-slate-500 font-mono text-[11px]">
              {tr('Syndic:', 'السنديك:')} {syndic?.name || quittance.syndicName}
            </p>
            <p className="text-slate-400 font-mono text-[10px]">
              RIB: {building.bankRib || tr('Non renseigné', 'غير مسجل')}
            </p>
          </div>

          <div className="p-3 bg-white rounded border border-slate-200 space-y-1">
            <span className="font-bold text-teal-800 block text-[11px] uppercase">
              {tr('Copropriétaire & Lot', 'المالك المشترك والوحدة')}
            </span>
            <p className="font-bold text-slate-900">{quittance.residentName}</p>
            <p className="text-slate-600 font-mono">
              {tr('Lot', 'شقة')} {quittance.apartmentNumber} · {quittance.tantiemes} / {buildingTantiemesBase}
            </p>
            <p className="text-slate-500 font-mono text-[11px]">
              CIN: {quittance.residentCin || tr('Non renseigné', 'غير محدد')}
            </p>
            <p className="text-slate-500 text-[11px]">{tr('Usage : Résidentiel', 'الاستعمال: سكني')}</p>
          </div>
        </div>

        <div className="bg-white rounded border border-slate-200 overflow-hidden text-xs">
          <div className="bg-teal-900 text-white p-2 font-bold flex justify-between">
            <span>
              {tr(
                `Désignation des charges (${receiptShortLawFr})`,
                `بيان التكاليف والمساهمات (${receiptShortLawAr})`,
              )}
            </span>
            <span>{tr('Montant Réglé', 'المبلغ المؤدى')}</span>
          </div>
          <div className="p-3 space-y-2">
            <div className="flex justify-between items-center text-slate-700">
              <span>{tr('1. Charges générales ordinaires', '1. التكاليف العامة الجارية')} ({quittance.periodCovered})</span>
              <span className="font-mono font-medium">
                {formatRecordedFund(quittance, 'chargesCourantesAmount', tr)}
              </span>
            </div>
            <div className="flex justify-between items-center text-emerald-800">
              <span>
                {tr(
                  `2. Provision Fonds de Réserve (${legal.citations.reserveFundRefFr})`,
                  `2. مساهمة صندوق الاحتياط (${legal.citations.reserveFundRefAr})`,
                )}
              </span>
              <span className="font-mono font-semibold">
                {formatRecordedFund(quittance, 'reserveFundAmount', tr)}
              </span>
            </div>
            <div className="pt-2 border-t border-slate-200 flex justify-between items-center font-bold text-slate-900 text-sm">
              <span>{tr('TOTAL REÇU ET QUITTANCÉ :', 'المجموع المستلم والمبرأ عنه:')}</span>
              <span className="font-mono text-teal-900 text-base">
                {currencyFormatter.format(quittance.amount)}
              </span>
            </div>
          </div>
        </div>

        <p className="text-[11px] text-slate-600 italic bg-amber-50/70 p-2.5 rounded border border-amber-200">
          {tr(
            '« Le Syndic soussigné donne quittance libératoire au copropriétaire pour ladite période. Cette attestation justifie de la régularité des cotisations au regard du Syndicat des Copropriétaires. »',
            '« يمنح وكيل الاتحاد (السنديك) الموقع أسفله إبراءً تاماً للمالك المشترك عن الفترة المذكورة. وتشهد هذه الوثيقة على انتظام أداء المساهمات تجاه اتحاد الملاك المشتركين. »',
          )}
        </p>

        <div className="flex justify-between items-end pt-2">
          <div className="text-[10px] text-slate-400 font-mono">
            <div>Hash : {quittance.id}</div>
            <div>
              {tr('Fait à', 'حرر بـ')} {building.city}, {tr('le', 'في')} {new Date().toLocaleDateString(isAr ? 'ar-MA' : 'fr-MA')}
            </div>
          </div>

          <div className="w-24 h-24 rounded-full border-2 border-dashed border-teal-700 flex flex-col items-center justify-center text-teal-800 font-mono text-[8px] text-center p-1 bg-teal-50/40">
            <span className="font-bold text-[7px]">SYNDICAT COPRO</span>
            <span className="font-extrabold text-[9px] text-teal-900">{tr('CERTIFIÉ', 'معتمد')}</span>
            <span className="font-bold text-[8px]">{tr('CONFORME', 'مطابق')}</span>
            <span className="text-[6px] truncate max-w-[76px]">{legal.citations.stampCodeFr}</span>
          </div>
        </div>
      </div>
    </Modal>
  );
};

export default QuittancePreviewModal;
