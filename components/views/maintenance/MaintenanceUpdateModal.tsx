import React, { useId, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Camera, Image as ImageIcon } from 'lucide-react';
import { remoteMutation, updateMaintenanceRequest } from '../../../firebase/services';
import type { MaintenanceRequest, Prestataire } from '../../../types';
import Form from '../../common/Form';
import Button from '../../common/Button';
import Modal from '../../common/Modal';
import CameraCaptureModal from '../../common/CameraCaptureModal';
import { useI18n } from '../../../hooks/useI18n';
import { useToast } from '../../common/Toast';
import { MAX_MAINTENANCE_PHOTOS } from './maintenanceMeta';
import { useMaintenancePhotoUpload } from './useMaintenancePhotoUpload';

interface MaintenanceUpdateModalProps {
  request: MaintenanceRequest;
  isResidentPortal: boolean;
  currentResidentName: string;
  currentApartmentNumber: string;
  prestataires: Prestataire[];
  providerName: (id?: string) => string;
  onClose: () => void;
  onSaved: (requestId: string) => void;
}

const resolveInitialProviderId = (req: MaintenanceRequest, prestataires: Prestataire[]): string =>
  req.prestataireId ||
  prestataires.find((p) => p.id === req.assignedTo)?.id ||
  (prestataires.filter((p) => p.name === req.assignedTo).length === 1
    ? prestataires.find((p) => p.name === req.assignedTo)!.id
    : '');

/** Syndic status/provider/cost update or resident follow-up note with photos, appended to the ticket journal. */
const MaintenanceUpdateModal: React.FC<MaintenanceUpdateModalProps> = ({
  request,
  isResidentPortal,
  currentResidentName,
  currentApartmentNumber,
  prestataires,
  providerName,
  onClose,
  onSaved,
}) => {
  const { tr } = useI18n();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const updateFormId = useId();
  const updatePhotoInputRef = useRef<HTMLInputElement | null>(null);
  const { isUploadingPhotos, handleUploadFiles } = useMaintenancePhotoUpload();
  const selectedRequest = request;

  const [editStatus, setEditStatus] = useState<MaintenanceRequest['status']>(request.status);
  const [editAssignedTo, setEditAssignedTo] = useState(() => resolveInitialProviderId(request, prestataires));
  const [editCost, setEditCost] = useState(request.cost !== undefined && request.cost !== null ? String(request.cost) : '');
  const [editInvoiceRef, setEditInvoiceRef] = useState(request.invoiceRef || '');
  const [stepTitle, setStepTitle] = useState(() =>
    isResidentPortal
      ? tr('Observation complémentaire du copropriétaire', 'ملاحظة إضافية من المالك المشترك')
      : request.status === 'pending'
      ? tr('Prise en charge & Assignation du prestataire', 'التكفل بالطلب وتعيين المهني')
      : tr("Point d'avancement de l'intervention", 'تحديث تقدم التدخل'),
  );
  const [stepNote, setStepNote] = useState('');
  const [stepPhotos, setStepPhotos] = useState<string[]>([]);
  const [isCameraOpen, setIsCameraOpen] = useState(false);

  const updateMutation = useMutation({
    mutationFn: (variables: {
      id: string;
      updates: Partial<MaintenanceRequest>;
      stepInfo: {
        title?: string;
        note?: string;
        updatedBy?: string;
        updatedByRole?: 'syndic' | 'resident' | 'provider';
        stepPhotos?: string[];
      };
    }) => updateMaintenanceRequest(variables.id, variables.updates, variables.stepInfo),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['maintenance'] });
      onSaved(vars.id);
    },
  });

  const handleSaveUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRequest) return;

    const updates: Partial<MaintenanceRequest> = isResidentPortal
      ? {}
      : {
          status: editStatus,
          assignedTo: editAssignedTo,
          prestataireId: editAssignedTo,
          cost: editCost.trim() !== '' ? parseFloat(editCost) : (null as any),
          invoiceRef: editInvoiceRef.trim(),
          syndicNotes: stepNote.trim(),
        };

    return updateMutation.mutateAsync({
      id: selectedRequest.id,
      updates,
      stepInfo: {
        title:
          stepTitle.trim() ||
          (isResidentPortal
            ? tr('Note du résident', 'ملاحظة الساكن')
            : tr('Mise à jour du statut par le Syndic', 'تحديث الحالة من طرف السنديك')),
        note:
          stepNote.trim() ||
          (editStatus === 'completed'
            ? tr('Travaux achevés et réceptionnés sans réserve.', 'انتهت الأشغال وتم استلامها بدون تحفظ.')
            : tr(`Mise à jour du dossier (${providerName(editAssignedTo) || 'Syndic'}).`, `تحديث الملف (${providerName(editAssignedTo) || 'السنديك'}).`)),
        updatedBy: isResidentPortal
          ? `${currentResidentName} (${currentApartmentNumber})`
          : tr('SyndicPro Gestion (Bureau Syndic)', 'مكتب السنديك'),
        updatedByRole: isResidentPortal ? 'resident' : 'syndic',
        stepPhotos,
      },
    });
  };

  return (
    <>
        <Modal
          isOpen={!!selectedRequest}
          busy={updateMutation.isPending || isUploadingPhotos}
          onClose={() => onClose()}
          title={
            isResidentPortal
              ? tr(
                  `Ajouter une note ou photo · Ticket #${selectedRequest.id.toUpperCase()}`,
                  `إضافة ملاحظة أو صورة · تذكرة #${selectedRequest.id.toUpperCase()}`
                )
              : tr(
                  `Mise à jour du Suivi & Transparence · Ticket #${selectedRequest.id.toUpperCase()}`,
                  `تحديث التتبع والشفافية · تذكرة #${selectedRequest.id.toUpperCase()}`
                )
          }
          footer={
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => onClose()}>
                {tr('Annuler', 'إلغاء')}
              </Button>
              <Button
                type="submit" form={updateFormId}
                disabled={updateMutation.isPending || isUploadingPhotos}
                className="bg-teal-700 hover:bg-teal-800 text-white font-bold"
              >
                {updateMutation.isPending
                  ? tr('Enregistrement...', 'جاري الحفظ...')
                  : tr('Enregistrer dans le journal', 'حفظ في السجل')}
              </Button>
            </div>
          }
        >
          <Form id={updateFormId} onSubmit={handleSaveUpdate} className="space-y-4 text-xs">
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
              <div className="font-bold text-slate-900 text-sm">
                {selectedRequest.title || selectedRequest.description}
              </div>
              <p className="text-slate-600 mt-0.5">{selectedRequest.description}</p>
            </div>

            {(selectedRequest as any).completionPending && <Button onClick={async()=>{try{await remoteMutation('confirmMaintenanceCompletion',[selectedRequest.id,tr('Intervention validée','تم تأكيد التدخل')]);void queryClient.invalidateQueries();onClose();}catch(e:any){showToast(e?.message || tr('Erreur lors de la validation.','خطأ أثناء التأكيد.'),'error');}}}>{tr('Confirmer la réparation','تأكيد الإصلاح')}</Button>}
            {selectedRequest.status === 'completed' && <Button onClick={async()=>{try{await remoteMutation('reopenMaintenance',[selectedRequest.id,tr('Réouverture demandée','طلب إعادة فتح')]);void queryClient.invalidateQueries();onClose();}catch(e:any){showToast(e?.message || tr('Erreur lors de la réouverture.','خطأ أثناء إعادة الفتح.'),'error');}}}>{tr('Réouvrir le signalement','إعادة فتح البلاغ')}</Button>}
            {!isResidentPortal && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {tr("Nouveau statut d'avancement :", 'حالة التقدم الجديدة:')}
                    </label>
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value as any)}
                      className="w-full p-2.5 rounded-lg border border-slate-300 bg-white font-semibold"
                    >
                      <option value="pending">{tr('⏳ 1. Reçu / En attente de prise en charge', '⏳ 1. مستلم / في انتظار التكفل')}</option>
                      <option value="in_progress">{tr("🔧 2-3. En cours d'intervention sur site", '🔧 2-3. قيد التدخل في عين المكان')}</option>
                      <option value="completed">{tr('✅ 4. Résolu, vérifié et clôturé', '✅ 4. تم الحل والتحقق والإغلاق')}</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="maintenance-provider" className="block font-bold text-slate-700 mb-1">
                      {tr('Prestataire / Artisan assigné :', 'المهني / المقاول المكلف:')}
                    </label>
                    <select
                      id="maintenance-provider"
                      value={editAssignedTo}
                      onChange={(e) => setEditAssignedTo(e.target.value)}
                      className="w-full p-2.5 rounded-lg border border-slate-300 bg-white"
                    >
                      <option value="">{tr('Non assigné', 'غير معين')}</option>
                      {prestataires.filter(p => p.active !== false).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} — {p.phone}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {tr("Coût de l'intervention (MAD TTC) :", 'تكلفة التدخل (درهم شاملة الضريبة):')}
                    </label>
                    <input
                      type="number"
                      value={editCost}
                      onChange={(e) => setEditCost(e.target.value)}
                      placeholder="Ex: 650"
                      className="w-full p-2.5 rounded-lg border border-slate-300 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {tr('N° Devis ou Facture Fournisseur :', 'رقم عرض السعر أو الفاتورة:')}
                    </label>
                    <input
                      type="text"
                      value={editInvoiceRef}
                      onChange={(e) => setEditInvoiceRef(e.target.value)}
                      placeholder="Ex: FAC-2026-441"
                      className="w-full p-2.5 rounded-lg border border-slate-300 font-mono"
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {tr("Titre de l'étape du journal :", 'عنوان مرحلة السجل:')}
              </label>
              <input
                type="text"
                value={stepTitle}
                onChange={(e) => setStepTitle(e.target.value)}
                placeholder={tr('Ex: Remplacement de la pièce effectué sur site...', 'مثال: تم استبدال القطعة في عين المكان...')}
                className="w-full p-2.5 rounded-lg border border-slate-300"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {tr('Note de transparence visible par les copropriétaires * :', 'ملاحظة الشفافية المرئية للملاك المشتركين * :')}
              </label>
              <textarea
                rows={3}
                required
                value={stepNote}
                onChange={(e) => setStepNote(e.target.value)}
                placeholder={tr(
                  'Détaillez le diagnostic technique, les travaux réalisés ou la date de passage prévue...',
                  'فصّل التشخيص التقني، الأشغال المنجزة أو تاريخ التدخل المرتقب...'
                )}
                className="w-full p-2.5 rounded-lg border border-slate-300"
              />
            </div>

            {/* Photo Attachment for Step */}
            <div className="space-y-2 pt-1 border-t border-slate-200">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label className="font-bold text-slate-700">
                  📷 {tr('Joindre des photos justificatives (Avant / Après travaux) :', 'إرفاق صور إثباتية (قبل / بعد الأشغال):')}
                </label>
                <input
                  type="file"
                  ref={updatePhotoInputRef}
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => handleUploadFiles(e.target.files, setStepPhotos)}
                />
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setIsCameraOpen(true)}
                    className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-bold flex items-center gap-1.5 shadow-2xs transition-colors"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>{tr('Prendre une photo', 'التقاط صورة بالكاميرا')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => updatePhotoInputRef.current?.click()}
                    className="px-2.5 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 font-bold flex items-center gap-1.5 transition-colors"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>{tr("Galerie / Fichier", 'من الجهاز')}</span>
                  </button>
                </div>
              </div>

              {stepPhotos.length > 0 && (
                <div className="flex items-center gap-2 pt-1">
                  {stepPhotos.map((p, idx) => (
                    <div key={idx} className="relative w-16 h-16 rounded-lg overflow-hidden border border-teal-400">
                      <img src={p} alt="" className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() =>
                          setStepPhotos((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="absolute top-0.5 end-0.5 w-4 h-4 rounded-full bg-rose-600 text-white text-[10px] flex items-center justify-center"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Form>
        </Modal>
      <CameraCaptureModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onCapture={(dataUrl) => setStepPhotos((prev) => [...prev, dataUrl].slice(0, MAX_MAINTENANCE_PHOTOS))}
      />
    </>
  );
};

export default MaintenanceUpdateModal;
