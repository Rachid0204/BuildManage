import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type {
  Apartment,
  Building,
  Charge,
  MaintenanceRequest,
  PaymentProof,
  Quittance,
  Resident,
  Syndic,
} from '../../../types';
import Card from '../../common/Card';
import Button from '../../common/Button';
import {
  AnnouncementsIcon,
  DocumentsIcon,
  PlusIcon,
  QuittanceIcon,
  WrenchIcon,
} from '../../icons/IconComponents';
import { useI18n } from '../../../hooks/useI18n';
import { generateQuittanceForCharge } from '../../../firebase/services';
import { generateQuittancePDF } from '../../../services/pdfOnDemand';
import type { ResidentTab } from './residentTypes';

interface ResidentOverviewActivityProps {
  activeBuilding: Building;
  activeSyndic?: Syndic;
  currentResident: Resident;
  currentApartment?: Apartment;
  myApartments: Apartment[];
  myCharges: Charge[];
  myProofs: PaymentProof[];
  myQuittances: Quittance[];
  myRequests: MaintenanceRequest[];
  paymentNotice: string;
  currencyFormatter: Intl.NumberFormat;
  dateLocale: string;
  getChargeRemainingCents: (charge: { amount: number; paidAmount?: number; status?: string }) => number;
  resolveProviderName: (assignedId?: string) => string;
  onSelectTab: (tab: ResidentTab) => void;
  onOpenPaymentProof: (chargeId: string) => void;
  onOpenReportModal: () => void;
  onOpenLightboxPhoto: (photo: string) => void;
  onPreviewQuittance: (quittance: Quittance) => void;
  onPreviewDocument: (docId: string) => void;
}

/** Resident overview lower grid: charges & proofs, maintenance preview, quittances, announcements, and official documents. */
const ResidentOverviewActivity: React.FC<ResidentOverviewActivityProps> = ({
  activeBuilding,
  activeSyndic,
  currentResident,
  currentApartment,
  myApartments,
  myCharges,
  myProofs,
  myQuittances,
  myRequests,
  paymentNotice,
  currencyFormatter,
  dateLocale,
  getChargeRemainingCents,
  resolveProviderName,
  onSelectTab,
  onOpenPaymentProof,
  onOpenReportModal,
  onOpenLightboxPhoto,
  onPreviewQuittance,
  onPreviewDocument,
}) => {
  const { tr } = useI18n();
  const queryClient = useQueryClient();
  const [isDownloadingChargeQuit, setIsDownloadingChargeQuit] = useState<string | null>(null);

  return (
    <>
    {/* Section: Pending Charges & Proofs */}
    {paymentNotice && <p role="status" className="p-3 rounded bg-emerald-50 text-emerald-800 text-sm">{paymentNotice}</p>}
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-7 space-y-4">
        <Card className="p-5">
          <div className="flex justify-between items-center pb-3 border-b border-slate-200">
            <div>
              <h3 className="font-bold text-slate-900 text-sm">
                {tr('Cotisations & Appels de Fonds', 'المساهمات وطلبات الأداء الشهرية')}
              </h3>
              <p className="text-xs text-slate-500">
                {tr(
                  'Réglez vos charges par virement et transmettez votre bordereau',
                  'أدّوا مساهماتكم عبر تحويل بنكي وأرسلوا إثبات الأداء'
                )}
              </p>
            </div>
          </div>

          <div className="divide-y divide-slate-100 mt-3">
            {myCharges.map((charge) => {
              const pendingProofsForCharge = myProofs.filter(
                (p) => p.chargeId === charge.id && p.status === 'pending'
              );
              const pendingProofCents = pendingProofsForCharge.reduce(
                (s, p) => s + Math.max(0, Math.round((p.amount || 0) * 100)),
                0
              );
              const proof = pendingProofsForCharge[0];
              const rejectedProof = myProofs.find((p) => p.chargeId === charge.id && p.status === 'rejected');
              const paidCents = Math.round((charge.paidAmount || 0) * 100);
              const remainingCents = getChargeRemainingCents(charge);
              const submittableCents = Math.max(0, remainingCents - pendingProofCents);
              const isPartial = charge.status !== 'paid' && paidCents > 0 && remainingCents > 0;
              const activeChargeReceipts = myQuittances.filter(
                (q) => q.chargeId === charge.id && !q.voidedAt
              );
              const chargeApartment =
                myApartments.find((a) => a.id === charge.apartmentId) || currentApartment;

              return (
                <div
                  key={charge.id}
                  className="py-3 flex items-center justify-between gap-3 text-xs sm:text-sm"
                >
                  <div>
                    <div className="font-semibold text-slate-900">{charge.description}</div>
                    <div className="text-xs text-slate-500 flex items-center gap-2 mt-0.5 flex-wrap">
                      <span>
                        {tr('Échéance :', 'تاريخ الاستحقاق :')}{' '}
                        {new Date(charge.dueDate).toLocaleDateString(dateLocale)}
                      </span>
                      {isPartial && (
                        <span className="text-sky-700 bg-sky-50 px-2 py-0.5 rounded font-medium">
                          {tr('Partiellement payée', 'مؤدى جزئياً')} ·{' '}
                          {tr('Réglé :', 'المؤدى:')} {currencyFormatter.format(paidCents / 100)} / {currencyFormatter.format(charge.amount)}
                        </span>
                      )}
                      {pendingProofsForCharge.length > 0 && (
                        <span className="text-amber-700 bg-amber-50 px-2 py-0.5 rounded font-medium">
                          {pendingProofsForCharge.length === 1
                            ? tr(
                                `Virement en cours de validation (Réf: ${proof.referenceNumber})`,
                                `تحويل قيد التحقق (مرجع: ${proof.referenceNumber})`
                              )
                            : tr(
                                `${pendingProofsForCharge.length} virements en validation (${currencyFormatter.format(pendingProofCents / 100)})`,
                                `${pendingProofsForCharge.length} تحويلات قيد التحقق (${currencyFormatter.format(pendingProofCents / 100)})`
                              )}
                        </span>
                      )}
                      {!proof && rejectedProof && charge.status !== 'paid' && (
                        <span className="text-rose-700">{tr('Justificatif rejeté :', 'إثبات مرفوض:')} {rejectedProof.rejectionReason || tr('Veuillez transmettre un nouveau justificatif.', 'يرجى إرسال إثبات جديد.')}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 sm:gap-3 shrink-0 flex-wrap justify-end">
                    <span className="font-mono font-bold text-slate-900">
                      {currencyFormatter.format(charge.status === 'paid' ? charge.amount : remainingCents / 100)}
                    </span>

                    {charge.status === 'paid' ? (
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                          {tr('✓ Réglé', '✓ مؤدى')}
                        </span>
                        <button
                          onClick={async () => {
                            try {
                              setIsDownloadingChargeQuit(charge.id);
                              const matchingQuit = activeChargeReceipts[0];
                              if (matchingQuit) {
                                const receiptApt =
                                  myApartments.find((a) => a.id === matchingQuit.apartmentId) ||
                                  chargeApartment;
                                await generateQuittancePDF(
                                  matchingQuit,
                                  activeBuilding!,
                                  activeSyndic,
                                  receiptApt,
                                  currentResident
                                );
                              } else if (activeBuilding) {
                                const generated = await generateQuittanceForCharge(
                                  charge.id,
                                  activeBuilding.id
                                );
                                queryClient.invalidateQueries({
                                  queryKey: ['quittances', currentResident?.id],
                                });
                                await generateQuittancePDF(
                                  generated,
                                  activeBuilding,
                                  activeSyndic,
                                  chargeApartment,
                                  currentResident
                                );
                              }
                            } finally {
                              setIsDownloadingChargeQuit(null);
                            }
                          }}
                          disabled={isDownloadingChargeQuit === charge.id}
                          className="px-2.5 py-1 text-xs bg-teal-50 hover:bg-teal-100 text-teal-700 font-semibold rounded transition-colors flex items-center gap-1"
                          title={tr(
                            'Télécharger la quittance libératoire officielle',
                            'تحميل وصل الإبراء الرسمي بصيغة PDF'
                          )}
                        >
                          <QuittanceIcon />
                          <span>
                            {isDownloadingChargeQuit === charge.id
                              ? tr('Génération...', 'جاري الإنشاء...')
                              : tr('Quittance PDF', 'وصل PDF')}
                          </span>
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        {activeChargeReceipts.length > 0 && (
                          <button
                            onClick={() =>
                              generateQuittancePDF(
                                activeChargeReceipts[0],
                                activeBuilding!,
                                activeSyndic,
                                myApartments.find(
                                  (a) => a.id === activeChargeReceipts[0].apartmentId
                                ) || chargeApartment,
                                currentResident
                              )
                            }
                            className="px-2.5 py-1 text-xs bg-teal-50 hover:bg-teal-100 text-teal-700 font-semibold rounded transition-colors flex items-center gap-1"
                          >
                            <QuittanceIcon />
                            <span>{tr('Quittance PDF', 'وصل PDF')}</span>
                          </button>
                        )}
                        {submittableCents > 0 ? (
                          <button
                            onClick={() => onOpenPaymentProof(charge.id)}
                            className="px-3 py-1 bg-teal-600 hover:bg-teal-700 text-white font-medium rounded text-xs transition-colors"
                          >
                            {tr('Transmettre Justificatif', 'إرسال إثبات الأداء')}
                          </button>
                        ) : (
                          <span className="text-xs font-semibold text-amber-700 bg-amber-50 px-2 py-1 rounded">
                            {tr('Vérification en cours', 'قيد التحقق')}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {myCharges.length === 0 && (
              <p className="text-center text-slate-500 text-xs py-4">
                {tr('Aucune charge enregistrée pour ce lot.', 'لا توجد أي مساهمات مسجلة لهذه الشقة.')}
              </p>
            )}
          </div>
        </Card>

        {/* Maintenance Tickets Section with Live Progress Preview */}
        <Card className="p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
            <div>
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <WrenchIcon />
                <span>
                  {tr('Suivi de mes Incidents & Réparations', 'تتبع الأعطاب وطلبات الإصلاح')}
                </span>
              </h3>
              <p className="text-xs text-slate-500">
                {tr(
                  "Consultez l'avancement, les notes du Syndic et les photos d'intervention",
                  'اطلعوا على مراحل التقدم، ملاحظات السنديك وصور التدخل التقني'
                )}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onSelectTab('maintenance')}
                className="px-3 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 font-bold text-xs transition-colors"
              >
                {tr('Suivi détaillé & photos →', 'تتبع مفصل وصور ←')}
              </button>
              <Button
                onClick={onOpenReportModal}
                className="text-xs flex items-center gap-1"
              >
                <PlusIcon />
                <span>{tr('Signaler', 'تبليغ')}</span>
              </Button>
            </div>
          </div>

          <div className="divide-y divide-slate-100 mt-3">
            {myRequests.map((req) => {
              const stage =
                req.status === 'completed'
                  ? 4
                  : req.status === 'in_progress'
                  ? (req.updates?.length || 0) >= 2
                    ? 3
                    : 2
                  : 1;
              return (
                <div key={req.id} className="py-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-bold text-slate-900">
                          {req.title || req.description}
                        </span>
                        <span className="text-slate-400 font-mono text-[11px]">
                          · {new Date(req.createdAt).toLocaleDateString(dateLocale)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 line-clamp-2">{req.description}</p>
                    </div>
                    <span
                      className={`text-xs px-2.5 py-0.5 rounded-full font-bold shrink-0 ${
                        req.status === 'completed'
                          ? 'bg-emerald-100 text-emerald-800'
                          : req.completionPending
                          ? 'bg-indigo-100 text-indigo-800'
                          : req.status === 'in_progress'
                          ? 'bg-blue-100 text-blue-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {req.status === 'completed'
                        ? tr('✓ Résolu', '✓ منجز')
                        : req.completionPending
                        ? tr('🔔 À valider', '🔔 للتأكيد')
                        : req.status === 'in_progress'
                        ? tr('🔧 En cours', '🔧 قيد الإنجاز')
                        : tr('⏳ Reçu', '⏳ تم الاستلام')}
                    </span>
                  </div>

                  {/* Mini Progress Bar */}
                  <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200/80 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-600 font-medium">
                        {req.prestataireId || req.assignedTo
                          ? `${tr('Prestataire :', 'مقدم الخدمة :')} ${resolveProviderName(req.prestataireId || req.assignedTo)}`
                          : tr(
                              "En attente d'assignation prestataire",
                              'في انتظار تعيين تقني مختص'
                            )}
                      </span>
                      <span className="font-mono font-bold text-teal-800">
                        {tr(`Étape ${stage}/4`, `مرحلة ${stage}/4`)}
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          req.status === 'completed'
                            ? 'bg-emerald-600'
                            : req.status === 'in_progress'
                            ? 'bg-teal-600'
                            : 'bg-amber-500'
                        }`}
                        style={{ width: `${(stage / 4) * 100}%` }}
                      />
                    </div>
                    {req.syndicNotes && (
                      <p className="text-[11px] text-slate-700 italic">
                        🏢 {tr('Note Syndic :', 'ملاحظة السنديك :')} « {req.syndicNotes} »
                      </p>
                    )}
                    {((req.photos && req.photos.length > 0) || req.photoUrl) && (
                      <div className="flex items-center gap-2 pt-1 overflow-x-auto">
                        {(req.photos && req.photos.length > 0
                          ? req.photos
                          : req.photoUrl
                          ? [req.photoUrl]
                          : []
                        ).map((photo, pIdx) => (
                          <button
                            key={pIdx}
                            type="button"
                            onClick={() => onOpenLightboxPhoto(photo)}
                            className="w-12 h-12 rounded-lg overflow-hidden border border-teal-300 shrink-0 hover:opacity-90 transition-opacity"
                            title={tr('Agrandir la photo', 'تكبير الصورة')}
                          >
                            <img
                              src={photo}
                              alt=""
                              className="w-full h-full object-cover"
                            />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {myRequests.length === 0 && (
              <p className="text-center text-slate-500 text-xs py-4">
                {tr('Aucun incident en cours.', 'لا يوجد أي عطب مسجل حالياً.')}
              </p>
            )}
          </div>
        </Card>
      </div>

      {/* Right Column: Quittances & Announcements */}
      <div className="lg:col-span-5 space-y-4">
        {/* Quittances Box */}
        <Card className="p-5">
          <div className="flex justify-between items-center pb-3 border-b border-slate-200">
            <h3 className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
              <QuittanceIcon />
              <span>
                {tr('Mes Quittances Certifiées', 'وصولات الأداء المعتمدة')}
              </span>
            </h3>
          </div>

          <div className="divide-y divide-slate-100 mt-3">
            {myQuittances.map((quit) => (
              <div
                key={quit.id}
                className="py-2.5 flex items-center justify-between gap-2"
              >
                <div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className={`font-mono font-bold text-xs ${quit.voidedAt ? 'text-rose-700 line-through' : 'text-teal-800'}`}>
                      {quit.quittanceNumber}
                    </span>
                    {quit.voidedAt && (
                      <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold">
                        {tr('Annulée', 'ملغى')}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {quit.periodCovered} · {currencyFormatter.format(quit.amount)}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => onPreviewQuittance(quit)}
                    className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded border border-slate-200 font-medium transition-colors"
                    title={tr("Consulter l'attestation libératoire", 'معاينة شهادة الإبراء')}
                  >
                    {tr('Aperçu', 'معاينة')}
                  </button>
                  {!quit.voidedAt && (
                    <button
                      onClick={() =>
                        generateQuittancePDF(
                          quit,
                          activeBuilding!,
                          activeSyndic,
                          myApartments.find((a) => a.id === quit.apartmentId) || currentApartment,
                          currentResident
                        )
                      }
                      className="px-2.5 py-1 text-xs bg-teal-50 hover:bg-teal-100 text-teal-700 font-semibold rounded transition-colors flex items-center gap-1"
                    >
                      <QuittanceIcon />
                      <span>PDF</span>
                    </button>
                  )}
                </div>
              </div>
            ))}

            {myQuittances.length === 0 && (
              <p className="text-center text-slate-500 text-xs py-4">
                {tr(
                  "Aucune quittance disponible pour l'instant. Dès validation de vos virements, vos quittances apparaîtront ici.",
                  'لا يوجد أي وصل متاح حالياً. بمجرد المصادقة على تحويلاتكم البنكية، ستظهر وصولاتكم المعتمدة هنا.'
                )}
              </p>
            )}
          </div>
        </Card>

        {/* Announcements Box */}
        <Card className="p-5">
          <h3 className="font-bold text-slate-900 text-sm flex items-center gap-1.5 pb-3 border-b border-slate-200">
            <AnnouncementsIcon />
            <span>{tr('Annonces de la Résidence', 'إعلانات وبلاغات الإقامة')}</span>
          </h3>

          <div className="space-y-3 mt-3">
            {(activeBuilding?.announcements || []).map((ann) => (
              <div key={ann.id} className="border-b border-slate-100 pb-3 last:border-b-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-semibold text-slate-900 text-xs">{ann.title}</p>
                  {ann.priority === 'urgent' && (
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                      {tr('Urgent', 'عاجل')}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-400 font-mono">
                  {new Date(ann.date).toLocaleDateString(dateLocale)}
                </p>
                <p className="text-xs text-slate-600 mt-1 whitespace-pre-line">
                  {ann.content}
                </p>
              </div>
            ))}
            {(!activeBuilding?.announcements || activeBuilding.announcements.length === 0) && (
              <p className="text-xs text-slate-500 py-3 text-center">
                {tr(
                  'Aucune annonce publiée pour cette résidence.',
                  'لا توجد أي إعلانات منشورة لهذه الإقامة.'
                )}
              </p>
            )}
          </div>
        </Card>

        {/* Official Co-ownership Documents Box */}
        <Card className="p-5">
          <h3 className="font-bold text-slate-900 text-sm flex items-center gap-1.5 pb-3 border-b border-slate-200">
            <DocumentsIcon />
            <span>
              {tr(
                'Documents Officiels de la Copropriété',
                'الوثائق الرسمية للملكية المشتركة'
              )}
            </span>
          </h3>
          <div className="divide-y divide-slate-100 mt-2">
            {(activeBuilding?.documents || []).map((docItem) => (
              <div
                key={docItem.id}
                className="py-2.5 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-slate-800 truncate">{docItem.name}</p>
                  <p className="text-[11px] text-slate-400 font-mono">
                    {docItem.size} ·{' '}
                    {new Date(docItem.uploadedAt).toLocaleDateString(dateLocale)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onPreviewDocument(docItem.id)}
                  className="px-2.5 py-1 rounded bg-slate-100 hover:bg-teal-50 hover:text-teal-800 text-slate-700 font-semibold text-xs shrink-0 transition-colors"
                >
                  {tr('Consulter', 'اطلاع')}
                </button>
              </div>
            ))}
            {(!activeBuilding?.documents || activeBuilding.documents.length === 0) && (
              <p className="text-xs text-slate-500 py-3 text-center">
                {tr('Aucun document publié.', 'لا توجد أي وثيقة منشورة.')}
              </p>
            )}
          </div>
        </Card>
      </div>
    </div>
    </>
  );
};

export default ResidentOverviewActivity;
