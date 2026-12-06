import React, { useId, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Camera, Image as ImageIcon } from 'lucide-react';
import { addMaintenanceRequest } from '../../../firebase/services';
import type { Apartment, Building, MaintenanceRequest } from '../../../types';
import Form from '../../common/Form';
import Button from '../../common/Button';
import Modal from '../../common/Modal';
import CameraCaptureModal from '../../common/CameraCaptureModal';
import { useI18n } from '../../../hooks/useI18n';
import { CATEGORY_META, MAX_MAINTENANCE_PHOTOS } from './maintenanceMeta';
import { useMaintenancePhotoUpload } from './useMaintenancePhotoUpload';

interface MaintenanceCreateModalProps {
  building: Building;
  isResidentPortal: boolean;
  currentResidentId: string;
  currentResidentName: string;
  currentApartmentNumber: string;
  myResidentApartments: Apartment[];
  onClose: () => void;
  onCreated: (created: MaintenanceRequest) => void;
}

/** New incident / repair request form (title, category, urgency, lot, location, description, photos). */
const MaintenanceCreateModal: React.FC<MaintenanceCreateModalProps> = ({
  building,
  isResidentPortal,
  currentResidentId,
  currentResidentName,
  currentApartmentNumber,
  myResidentApartments,
  onClose,
  onCreated,
}) => {
  const { tr, isAr } = useI18n();
  const queryClient = useQueryClient();
  const createFormId = useId();
  const newTicketPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const { isUploadingPhotos, handleUploadFiles } = useMaintenancePhotoUpload();

  const [newTitle, setNewTitle] = useState('');
  const [newLocation, setNewLocation] = useState('');
  const [newApartmentId, setNewApartmentId] = useState<string>('common');
  const [newCategory, setNewCategory] = useState<MaintenanceRequest['category']>('elevator');
  const [newPriority, setNewPriority] = useState<MaintenanceRequest['priority']>('medium');
  const [newDescription, setNewDescription] = useState('');
  const [newPhotos, setNewPhotos] = useState<string[]>([]);
  const [isCameraOpen, setIsCameraOpen] = useState(false);

  const createMutation = useMutation({
    mutationFn: addMaintenanceRequest,
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['maintenance'] });
      onCreated(created);
    },
  });

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newDescription.trim()) throw new Error(tr('Le titre et la description sont obligatoires.', 'العنوان والوصف مطلوبان.'));

    const catLabel = isAr ? CATEGORY_META[newCategory].labelAr : CATEGORY_META[newCategory].labelFr;
    const selectedApt =
      newApartmentId && newApartmentId !== 'common'
        ? (building.apartments || []).find((a) => !a.archivedAt && a.id === newApartmentId)
        : undefined;
    const resolvedApartmentId =
      newApartmentId === 'common'
        ? 'common'
        : selectedApt
        ? selectedApt.id
        : isResidentPortal && myResidentApartments.length === 1
        ? myResidentApartments[0].id
        : 'common';
    const resolvedApartmentNumber =
      resolvedApartmentId === 'common'
        ? 'Parties Communes'
        : selectedApt
        ? `Lot ${selectedApt.number}`
        : isResidentPortal && myResidentApartments.length === 1
        ? `Lot ${myResidentApartments[0].number}`
        : currentApartmentNumber || 'Parties Communes';

    return createMutation.mutateAsync({
      buildingId: building.id,
      residentId: isResidentPortal ? currentResidentId : '',
      residentName: isResidentPortal ? currentResidentName : tr('Bureau Syndic', 'مكتب السنديك'),
      apartmentId: resolvedApartmentId,
      apartmentNumber: resolvedApartmentNumber,
      title: newTitle.trim() || `${catLabel} — ${newLocation || tr('Immeuble', 'العمارة')}`,
      location: newLocation.trim() || tr('Parties communes de la résidence', 'الأجزاء المشتركة للإقامة'),
      category: newCategory,
      priority: newPriority,
      description: newDescription.trim(),
      status: 'pending',
      photos: newPhotos,
      photoUrl: newPhotos[0],
      createdAt: new Date().toISOString(),
    });
  };

  return (
    <>
        <Modal
          isOpen
          busy={createMutation.isPending || isUploadingPhotos}
          onClose={() => onClose()}
          title={tr('Signaler un incident ou demander une réparation', 'التبليغ عن عطب أو طلب إصلاح')}
          footer={
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => onClose()}>
                {tr('Annuler', 'إلغاء')}
              </Button>
              <Button
                type="submit" form={createFormId}
                disabled={createMutation.isPending || isUploadingPhotos}
                className="bg-teal-700 hover:bg-teal-800 text-white font-bold"
              >
                {createMutation.isPending
                  ? tr('Transmission...', 'جاري الإرسال...')
                  : tr('Envoyer le signalement', 'إرسال التبليغ')}
              </Button>
            </div>
          }
        >
          <Form id={createFormId} onSubmit={handleCreateTicket} className="space-y-4 text-xs">
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {tr("Titre court de l'incident * :", 'عنوان مختصر للعطب * :')}
              </label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder={tr("Ex: Fuite d'eau robinet jardin / Panne interphone entrée...", 'مثال: تسرب مياه في الحديقة / عطب في الأنترفون...')}
                className="w-full p-2.5 rounded-lg border border-slate-300"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">{tr('Catégorie :', 'الفئة:')}</label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as any)}
                  className="w-full p-2.5 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="elevator">🛗 {tr('Ascenseur & Monte-charge', 'المصعد والآليات')}</option>
                  <option value="plumbing">🚰 {tr('Plomberie & Canalisation', 'السباكة وقنوات المياه')}</option>
                  <option value="electrical">⚡ {tr('Électricité & Éclairage', 'الكهرباء والإنارة')}</option>
                  <option value="common_area">🏢 {tr('Parties Communes & Hall', 'الأجزاء المشتركة والبهو')}</option>
                  <option value="cleaning">🧹 {tr('Propreté & Hygiène', 'النظافة والصحة')}</option>
                  <option value="security">🛡️ {tr('Sécurité, Portail & Accès', 'الأمن، البوابة والولوج')}</option>
                  <option value="other">🔧 {tr('Autre', 'أخرى')}</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">{tr("Niveau d'urgence :", 'مستوى الاستعجال:')}</label>
                <select
                  value={newPriority}
                  onChange={(e) => setNewPriority(e.target.value as any)}
                  className="w-full p-2.5 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="low">🟢 {tr('Normale', 'عادي')}</option>
                  <option value="medium">🟠 {tr('Moyenne', 'متوسط')}</option>
                  <option value="high">🔴 {tr('Urgente (Sécurité / Fuite / Ascenseur bloqué)', 'مستعجل (أمن / تسرب / مصعد متوقف)')}</option>
                  <option value="emergency">🚨 {tr('Urgence Critique (Intervention immédiate)', 'طوارئ قصوى (تدخل فوري)')}</option>
                </select>
              </div>
            </div>

            {((isResidentPortal && myResidentApartments.length > 0) ||
              (!isResidentPortal && (building.apartments || []).some((a) => !a.archivedAt))) && (
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {tr('Lot concerné / Parties communes :', 'الشقة المعنية / الأجزاء المشتركة:')}
                </label>
                <select
                  value={newApartmentId}
                  onChange={(e) => setNewApartmentId(e.target.value)}
                  className="w-full p-2.5 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="common">
                    🏢 {tr('Parties Communes (Hall, Escalier, Parking, Ascenseur...)', 'الأجزاء المشتركة (البهو، الدرج، المرآب، المصعد...)')}
                  </option>
                  {(isResidentPortal
                    ? myResidentApartments
                    : (building.apartments || []).filter((a) => !a.archivedAt)
                  ).map((apt) => (
                    <option key={apt.id} value={apt.id}>
                      🚪 {tr(`Lot ${apt.number}`, `شقة ${apt.number}`)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {tr("Emplacement précis dans l'immeuble :", 'الموقع الدقيق داخل العمارة:')}
              </label>
              <input
                type="text"
                value={newLocation}
                onChange={(e) => setNewLocation(e.target.value)}
                placeholder={tr('Ex: Sous-sol -1 près du local technique / Palier 3ème étage...', 'مثال: الطابق تحت الأرضي -1 / بهو الطابق الثالث...')}
                className="w-full p-2.5 rounded-lg border border-slate-300"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {tr('Description détaillée du constat * :', 'وصف مفصل للعطب * :')}
              </label>
              <textarea
                rows={3}
                required
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                placeholder={tr(
                  'Précisez les symptômes constatés pour faciliter le diagnostic du prestataire...',
                  'حدد تفاصيل العطب الملاحظ لتسهيل التشخيص على المهني...'
                )}
                className="w-full p-2.5 rounded-lg border border-slate-300"
              />
            </div>

            <div className="space-y-2 pt-1 border-t border-slate-200">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label className="font-bold text-slate-700">
                  📷 {tr("Photo de l'anomalie (Caméra ou Galerie) :", 'صورة العطب (الكاميرا أو المعرض):')}
                </label>
                <input
                  type="file"
                  ref={newTicketPhotoInputRef}
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => handleUploadFiles(e.target.files, setNewPhotos)}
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
                    onClick={() => newTicketPhotoInputRef.current?.click()}
                    className="px-2.5 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 font-bold flex items-center gap-1.5 transition-colors"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>{tr('+ Choisir une photo', '+ اختيار صورة')}</span>
                  </button>
                </div>
              </div>

              {newPhotos.length > 0 && (
                <div className="flex items-center gap-2 pt-1 flex-wrap">
                  {newPhotos.map((p, idx) => (
                    <div key={idx} className="relative w-16 h-16 rounded-lg overflow-hidden border border-teal-400">
                      <img src={p} alt="" className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() =>
                          setNewPhotos((prev) => prev.filter((_, i) => i !== idx))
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
        onCapture={(dataUrl) => setNewPhotos((prev) => [...prev, dataUrl].slice(0, MAX_MAINTENANCE_PHOTOS))}
      />
    </>
  );
};

export default MaintenanceCreateModal;
